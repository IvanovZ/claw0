import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { Globe, Key, Play, Square, Trash2 } from "lucide-react";

interface Script {
	path: string;
	language: string;
	name: string;
}

function App() {
	const [scripts, setScripts] = useState<Script[]>([]);
	const [language, setLanguage] = useState<string>("zh");
	const [apiKey, setApiKey] = useState<string>("");
	const [apiKeySaved, setApiKeySaved] = useState<boolean>(false);
	const [selectedScript, setSelectedScript] = useState<Script | null>(null);
	const [isRunning, setIsRunning] = useState<boolean>(false);

	const terminalRef = useRef<HTMLDivElement>(null);
	const xtermRef = useRef<Terminal | null>(null);
	const fitAddonRef = useRef<FitAddon | null>(null);
	const wsRef = useRef<WebSocket | null>(null);

	useEffect(() => {
		// Fetch available scripts
		fetch("http://localhost:8000/api/scripts")
			.then((res) => res.json())
			.then((data) => {
				setScripts(data.scripts);
			})
			.catch((err) => console.error("Failed to fetch scripts:", err));

		// Initialize xterm.js
		if (terminalRef.current && !xtermRef.current) {
			const term = new Terminal({
				theme: {
					background: "#020617",
					foreground: "#f8fafc",
					cursor: "#6366f1",
				},
				fontFamily: "JetBrains Mono, monospace",
				fontSize: 14,
				cursorBlink: true,
				convertEol: true,
			});

			const fitAddon = new FitAddon();
			term.loadAddon(fitAddon);
			term.open(terminalRef.current);
			fitAddon.fit();

			term.writeln("\x1b[1;36mClaw0 Gateway Terminal Initialized.\x1b[0m");
			term.writeln("Select a script and click Run.");

			xtermRef.current = term;
			fitAddonRef.current = fitAddon;

			// Handle window resize
			const handleResize = () => fitAddon.fit();
			window.addEventListener("resize", handleResize);
			return () => window.removeEventListener("resize", handleResize);
		}
	}, []);

	const startScript = () => {
		if (!selectedScript) return;
		if (!apiKeySaved || !apiKey) {
			alert("Please save your Anthropic API Key first.");
			return;
		}

		if (xtermRef.current) {
			xtermRef.current.clear();
			xtermRef.current.writeln(
				`\x1b[1;32m> Starting ${selectedScript.name}...\x1b[0m`,
			);
		}

		setIsRunning(true);

		// Connect to WebSocket
		const encodedPath = encodeURIComponent(selectedScript.path);
		const encodedKey = encodeURIComponent(apiKey);
		const wsUrl = `ws://localhost:8000/ws/run?script_path=${encodedPath}&api_key=${encodedKey}`;

		const ws = new WebSocket(wsUrl);
		wsRef.current = ws;

		ws.onopen = () => {
			// Setup terminal input to send to websocket
			xtermRef.current?.onData((data) => {
				if (ws.readyState === WebSocket.OPEN) {
					ws.send(data);
				}
			});
		};

		ws.onmessage = async (event) => {
			if (typeof event.data === "string") {
				xtermRef.current?.write(event.data);
			} else if (event.data instanceof Blob) {
				// Handle binary data from PTY
				const text = await event.data.text();
				xtermRef.current?.write(text);
			}
		};

		ws.onclose = () => {
			setIsRunning(false);
			xtermRef.current?.writeln("\r\n\x1b[1;33m[Connection closed]\x1b[0m");
		};

		ws.onerror = (err) => {
			console.error("WebSocket error:", err);
			setIsRunning(false);
			xtermRef.current?.writeln("\r\n\x1b[1;31m[WebSocket Error]\x1b[0m");
		};
	};

	const stopScript = () => {
		if (wsRef.current) {
			wsRef.current.close();
			wsRef.current = null;
		}
		setIsRunning(false);
	};

	const clearTerminal = () => {
		if (xtermRef.current) {
			xtermRef.current.clear();
			xtermRef.current.writeln("\x1b[1;36mTerminal cleared.\x1b[0m");
		}
	};

	// Filter and sort scripts for the selected language
	const filteredScripts = scripts
		.filter((s) => s.language === language)
		.sort((a, b) => a.name.localeCompare(b.name));

	return (
		<div className="flex h-screen w-full bg-[#020617] text-slate-200 font-sans">
			{/* Sidebar */}
			<aside className="w-64 flex flex-col border-r border-slate-800 bg-[#020617]">
				<div className="p-4 border-b border-slate-800">
					<h1 className="text-2xl font-bold text-indigo-400 tracking-tight">
						Claw0
					</h1>
					<p className="text-xs text-slate-400 mt-1">Agent Gateway Learning</p>
				</div>

				<div className="p-4 border-b border-slate-800 flex items-center justify-between">
					<div className="flex items-center gap-2 text-sm font-medium text-slate-300">
						<Globe size={16} /> Language
					</div>
					<select
						value={language}
						onChange={(e) => {
							setLanguage(e.target.value);
							setSelectedScript(null);
						}}
						className="bg-slate-900 border border-slate-700 text-sm rounded-md px-2 py-1 outline-none focus:border-indigo-500"
					>
						<option value="zh">中文</option>
						<option value="en">English</option>
						<option value="ja">日本語</option>
					</select>
				</div>

				<div className="flex-1 overflow-y-auto py-2">
					{filteredScripts.map((script) => (
						<button
							type="button"
							key={script.path}
							onClick={() => !isRunning && setSelectedScript(script)}
							disabled={isRunning}
							className={`w-full text-left px-4 py-3 text-sm transition-colors flex items-center gap-3 ${
								selectedScript?.path === script.path
									? "bg-indigo-900/30 border-l-2 border-indigo-500 text-indigo-300"
									: "hover:bg-slate-800/50 text-slate-400 border-l-2 border-transparent"
							} ${isRunning ? "opacity-50 cursor-not-allowed" : ""}`}
						>
							<div className="truncate">{script.name}</div>
						</button>
					))}
				</div>
			</aside>

			{/* Main Content */}
			<main className="flex-1 flex flex-col min-w-0 bg-[#051424]">
				{/* Configuration Bar */}
				<header className="p-4 lg:p-6 border-b border-slate-800 flex flex-wrap gap-4 items-end justify-between bg-[#0F172A]">
					<div className="flex-1 max-w-md">
						<label
							htmlFor="api-key"
							className="block text-xs font-semibold text-slate-400 mb-2 uppercase tracking-wider"
						>
							API Configuration
						</label>
						<div className="flex gap-2">
							<div className="relative flex-1">
								<Key
									className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
									size={16}
								/>
								<input
									id="api-key"
									type="password"
									value={apiKey}
									onChange={(e) => {
										setApiKey(e.target.value);
										setApiKeySaved(false);
									}}
									placeholder="sk-ant-api03-..."
									className="w-full bg-[#020617] border border-slate-700 rounded-md py-2 pl-9 pr-4 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all"
								/>
							</div>
							<button
								type="button"
								onClick={() => setApiKeySaved(true)}
								className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
									apiKeySaved
										? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/50"
										: "bg-indigo-600 hover:bg-indigo-500 text-white"
								}`}
							>
								{apiKeySaved ? "Saved" : "Save Key"}
							</button>
						</div>
					</div>
				</header>

				{/* Terminal Section */}
				<div className="flex-1 flex flex-col p-4 lg:p-6 min-h-0">
					<div className="flex items-center justify-between mb-3">
						<h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
							Terminal Output
						</h2>
						<div className="flex gap-2">
							<button
								type="button"
								onClick={clearTerminal}
								className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
								title="Clear Terminal"
							>
								<Trash2 size={16} />
							</button>

							{!isRunning ? (
								<button
									type="button"
									onClick={startScript}
									disabled={!selectedScript}
									className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-bold transition-all ${
										selectedScript
											? "bg-indigo-600 hover:bg-indigo-500 text-white shadow-[0_0_15px_rgba(99,102,241,0.3)]"
											: "bg-slate-800 text-slate-500 cursor-not-allowed"
									}`}
								>
									<Play size={16} fill="currentColor" /> Run Script
								</button>
							) : (
								<button
									type="button"
									onClick={stopScript}
									className="flex items-center gap-2 px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 border border-red-500/50 rounded-md text-sm font-bold transition-all"
								>
									<Square size={16} fill="currentColor" /> Stop
								</button>
							)}
						</div>
					</div>

					<div className="flex-1 bg-[#020617] border border-slate-700 rounded-lg overflow-hidden relative shadow-inner">
						<div ref={terminalRef} className="absolute inset-0 p-4" />
					</div>
				</div>
			</main>
		</div>
	);
}

export default App;
