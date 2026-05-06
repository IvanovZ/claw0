import os
import pty
import subprocess
import select
import asyncio
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import glob

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Adjust this for production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/api/scripts")
async def get_scripts():
    # Discover scripts in the sessions/ directory
    # We will look for sessions/<lang>/s*.py
    scripts = []
    for filepath in glob.glob("sessions/*/*.py"):
        # e.g., sessions/en/s01_agent_loop.py
        parts = filepath.split('/')
        if len(parts) >= 3:
            lang = parts[1]
            filename = parts[2]
            scripts.append({
                "path": filepath,
                "language": lang,
                "name": filename
            })
    return {"scripts": scripts}

@app.websocket("/ws/run")
async def websocket_endpoint(websocket: WebSocket, script_path: str, api_key: str = ""):
    await websocket.accept()

    # Simple validation to ensure it's a script in sessions/
    if not script_path.startswith("sessions/") or not script_path.endswith(".py") or ".." in script_path:
        await websocket.send_text("Invalid script path\r\n")
        await websocket.close()
        return

    if not os.path.exists(script_path):
        await websocket.send_text("Script not found\r\n")
        await websocket.close()
        return

    # Prepare environment with the API key
    env = os.environ.copy()
    if api_key:
        env["ANTHROPIC_API_KEY"] = api_key
        # For compatibility with some scripts that might check the .env logic, we inject it directly

    try:
        # Create a pseudoterminal
        master_fd, slave_fd = pty.openpty()

        # Start the script as a subprocess attached to the pty
        process = subprocess.Popen(
            ["python", script_path],
            stdin=slave_fd,
            stdout=slave_fd,
            stderr=slave_fd,
            env=env,
            close_fds=True,
            cwd=os.path.abspath(".") # Ensure it runs from root so it finds workspace/ etc.
        )
        os.close(slave_fd)

        # Function to read from PTY and send to websocket
        async def read_from_pty():
            loop = asyncio.get_event_loop()
            try:
                while True:
                    if process.poll() is not None:
                        break

                    # Use select to wait for output without blocking the async loop
                    r, _, _ = await loop.run_in_executor(None, select.select, [master_fd], [], [], 0.1)
                    if r:
                        data = os.read(master_fd, 1024)
                        if not data:
                            break
                        await websocket.send_bytes(data)
                    else:
                        await asyncio.sleep(0.01)
            except Exception as e:
                print(f"Error reading from PTY: {e}")
            finally:
                if process.poll() is None:
                    process.terminate()
                try:
                    os.close(master_fd)
                except:
                    pass
                try:
                    await websocket.send_text("\r\n[Process exited]\r\n")
                    await websocket.close()
                except:
                    pass

        # Function to read from websocket and write to PTY
        async def read_from_ws():
            try:
                while True:
                    data = await websocket.receive_text()
                    os.write(master_fd, data.encode())
            except WebSocketDisconnect:
                print("Client disconnected")
            except Exception as e:
                print(f"Error reading from WS: {e}")
            finally:
                if process.poll() is None:
                    process.terminate()

        # Run both loops concurrently
        await asyncio.gather(
            read_from_pty(),
            read_from_ws()
        )

    except Exception as e:
        print(f"Websocket error: {e}")
        try:
            await websocket.close()
        except:
            pass

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
