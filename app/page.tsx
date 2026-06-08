"use client";

import { useState, FormEvent, useRef, useEffect, useCallback } from "react";
import { supabase } from '@/lib/supabaseClient';
// Groq API helper (OpenAI-compatible REST API)
import { Network, ArrowRight, Loader2, Terminal, Download, Image as ImageIcon, History, X, Copy, Check } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { toPng } from "html-to-image";

import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  useNodesState,
  useEdgesState,
  Handle,
  Position,
  ReactFlowProvider,
  useReactFlow,
  NodeProps,
  Node,
  Edge
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import dagre from 'dagre';

const GROQ_API_KEY = process.env.NEXT_PUBLIC_GROQ_API_KEY;
const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile";

const REQUEST_TIMEOUT_MS = 60_000;
const PDF_TIMEOUT_MS = 120_000;

async function groqChat(messages: { role: string, content: string }[], timeoutMs: number = REQUEST_TIMEOUT_MS): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(GROQ_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages,
        response_format: { type: "json_object" },
        temperature: 0.7,
        max_tokens: 2048
      }),
      signal: controller.signal
    });

    clearTimeout(timer);

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Groq API error (${res.status}): ${errBody}`);
    }

    const data = await res.json();
    return data.choices?.[0]?.message?.content || "{}";
  } catch (err: any) {
    clearTimeout(timer);
    throw err;
  }
}

interface RUE_Response {
  term: string;
  explanation: string;
  concepts: string[];
  related_questions?: string[];
}

const dagreGraph = new dagre.graphlib.Graph();
dagreGraph.setDefaultEdgeLabel(() => ({}));

const nodeWidth = 250;
const nodeHeight = 60;

const getLayoutedElements = (nodes: Node[], edges: Edge[], direction = 'LR') => {
  dagreGraph.setGraph({ rankdir: direction, ranksep: 80, nodesep: 40 });

  nodes.forEach((node) => {
    dagreGraph.setNode(node.id, { width: nodeWidth, height: nodeHeight });
  });

  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);
  });

  dagre.layout(dagreGraph);

  const newNodes = nodes.map((node) => {
    const nodeWithPosition = dagreGraph.node(node.id);
    return {
      ...node,
      targetPosition: Position.Left,
      sourcePosition: Position.Right,
      position: {
        x: nodeWithPosition.x - nodeWidth / 2,
        y: nodeWithPosition.y - nodeHeight / 2,
      },
    };
  });

  return { nodes: newNodes, edges };
};

const palettes = [
  { bg: '#3b0764', border: '#9333ea', text: '#d8b4fe' }, // purple
  { bg: '#2e1065', border: '#7e22ce', text: '#c084fc' }, // violet
  { bg: '#4a044e', border: '#d946ef', text: '#f0abfc' }, // fuchsia
  { bg: '#1e1b4b', border: '#6366f1', text: '#a5b4fc' }, // indigo
  { bg: '#4c1d95', border: '#8b5cf6', text: '#a78bfa' }, // primary purple
  { bg: '#312e81', border: '#818cf8', text: '#c7d2fe' }, // soft indigo
];

const getPalette = (term: string) => {
  let hash = 0;
  for (let i = 0; i < term.length; i++) {
    hash = term.charCodeAt(i) + ((hash << 5) - hash);
  }
  return palettes[Math.abs(hash) % palettes.length];
};

const CustomNode = ({ data }: NodeProps) => {
  const bgColor = (data.bgColor as string) || '#18181b';
  const borderColor = (data.borderColor as string) || '#3f3f46';
  const textColor = (data.textColor as string) || '#d4d4d8';
  const shadowColor = (data.shadowColor as string) || 'transparent';
  const isActive = data.isActive as boolean;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="px-5 py-3 rounded-xl border text-sm font-mono transition-all duration-300 w-[250px] flex items-center justify-between"
      style={{
        backgroundColor: bgColor,
        borderColor: borderColor,
        color: textColor,
        boxShadow: shadowColor !== 'transparent' ? `0 0 20px ${shadowColor}40` : 'none'
      }}
    >
      <Handle type="target" position={Position.Left} className="!bg-purple-500/50 !w-2 !h-2 !border-none !-ml-1" />
      <div className="flex items-center gap-3 truncate">
        {isActive && <div className="w-2 h-2 rounded-full animate-pulse flex-shrink-0" style={{ backgroundColor: textColor }} />}
        <span className="truncate" title={data.label as string}>{data.label as string}</span>
      </div>
      <Handle type="source" position={Position.Right} className="!bg-purple-500/50 !w-2 !h-2 !border-none !-mr-1" />
    </motion.div>
  );
};

const nodeTypes = { custom: CustomNode };

function FlowUpdater({ nodes }: { nodes: Node[] }) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    if (nodes.length > 0) {
      setTimeout(() => {
        fitView({ padding: 0.2, duration: 800 });
      }, 50);
    }
  }, [nodes.length, fitView]);

  return null;
}

// ADDED: highlight function
function highlightConcepts(text: string, concepts: string[]) {
  let result = text;

  // Sort concepts by length descending to prevent partial matches
  const sortedConcepts = [...concepts].sort((a, b) => b.length - a.length);

  sortedConcepts.forEach((concept) => {
    // Escape regex special characters
    const escapedConcept = concept.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match only outside of HTML tags to avoid breaking injected spans
    const regex = new RegExp(`(${escapedConcept})(?![^<]*>)`, "gi");

    result = result.replace(
      regex,
      `<span class="text-purple-400 cursor-pointer hover:underline" data-concept="${concept}">$1</span>`
    );
  });

  return result;
}

// ADDED: pdf extraction
async function extractTextFromPDF(file: File) {
  const pdfjsLib = await import("pdfjs-dist");

  if (typeof window !== "undefined") {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;

  let text = "";

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();

    const pageText = content.items
      .map((item: any) => item.str || "")
      .join(" ");
    text += pageText + "\n";
  }

  console.log("Extracted text length:", text.length);

  return text.slice(0, 8000);
}

// FIXED: Gemini call
async function analyzePDF(text: string) {
  const prompt = `
Analyze this document and return ONLY JSON:

{
  "term": "Document Summary",
  "explanation": "2–3 sentence summary",
  "concepts": ["...", "..."],
  "related_questions": ["...", "..."]
}

Document:
${text}
`;

  const rawText = await groqChat([
    { role: "system", content: "You analyze documents and return structured JSON. Return ONLY valid JSON with no markdown formatting." },
    { role: "user", content: prompt }
  ], PDF_TIMEOUT_MS);

  const cleanText = rawText.replace(/```json/g, '').replace(/```/g, '').trim();

  return JSON.parse(cleanText);
}

export default function Page() {
  const [input, setInput] = useState("");
  const [language, setLanguage] = useState("English");
  const [level, setLevel] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mindMap, setMindMap] = useState<{ root: string, children: string[] } | null>(null);
  const [understood, setUnderstood] = useState<boolean | null>(null);

  const [cache, setCache] = useState<Record<string, RUE_Response>>({});
  const [activeTermId, setActiveTermId] = useState<string | null>(null);

  const [searchHistory, setSearchHistory] = useState<{ id: string, term: string, timestamp: number }[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    const savedHistory = localStorage.getItem('rue_history');
    const savedCache = localStorage.getItem('rue_cache');

    if (savedHistory) setSearchHistory(JSON.parse(savedHistory));
    if (savedCache) setCache(JSON.parse(savedCache));
  }, []);

  useEffect(() => {
    localStorage.setItem('rue_history', JSON.stringify(searchHistory));
    localStorage.setItem('rue_cache', JSON.stringify(cache));
  }, [searchHistory, cache]);

  const addToHistory = useCallback((id: string, term: string) => {
    setSearchHistory(prev => {
      const filtered = prev.filter(item => item.id !== id);
      return [{ id, term, timestamp: Date.now() }, ...filtered].slice(0, 50);
    });
  }, []);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const nodesRef = useRef<Node[]>([]);
  const edgesRef = useRef<Edge[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nodesRef.current = nodes;
    edgesRef.current = edges;
  }, [nodes, edges]);

  const updateGraph = useCallback((term: string, sourceTermId: string | null) => {
    const termId = term.toLowerCase();
    let newNodes = [...nodesRef.current];
    let newEdges = [...edgesRef.current];

    if (!newNodes.find(n => n.id === termId)) {
      newNodes.push({
        id: termId,
        type: 'custom',
        data: { label: term, isActive: false },
        position: { x: 0, y: 0 }
      });
    }

    if (sourceTermId && sourceTermId !== termId) {
      const edgeId = `${sourceTermId}-${termId}`;
      if (!newEdges.find(e => e.id === edgeId)) {
        const palette = getPalette(term);
        newEdges.push({
          id: edgeId,
          source: sourceTermId,
          target: termId,
          animated: true,
          style: { stroke: palette.border, strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: palette.border }
        });
      }
    }

    newNodes = newNodes.map(n => {
      const isActive = n.id === termId;
      const palette = getPalette(n.data.label as string);
      return {
        ...n,
        data: {
          ...n.data,
          isActive,
          bgColor: isActive ? palette.bg : '#18181b',
          borderColor: isActive ? palette.border : '#3f3f46',
          textColor: isActive ? palette.text : '#d4d4d8',
          shadowColor: isActive ? palette.border : 'transparent'
        }
      };
    });

    const layouted = getLayoutedElements(newNodes, newEdges);
    setNodes(layouted.nodes);
    setEdges(layouted.edges);
    return layouted;
  }, [setNodes, setEdges]);

  const fetchUnderstanding = async (term: string, sourceTermId: string | null = null, isUnderstood: boolean | null = null) => {
    const query = term.trim();
    if (!query) return;

    const queryId = query.toLowerCase();

    if (cache[queryId] && isUnderstood !== false) {
      updateGraph(query, sourceTermId);
      setActiveTermId(queryId);
      setInput(query);
      setMindMap({ root: cache[queryId].term, children: cache[queryId].concepts });
      if (isUnderstood === null) setUnderstood(null);
      addToHistory(queryId, cache[queryId].term);
      return;
    }

    setLoading(true);
    setError(null);
    setInput(query);
    if (isUnderstood === null) setUnderstood(null);

    try {
      // UPDATED: API request
      const payload = {
        user_input: query,
        user_id: "demo-user",
        language: language,
        level: level,
        understood: isUnderstood !== null ? isUnderstood : understood
      };

      const systemPrompt = `You are the core intelligence of a Recursive Understanding Engine (RUE).
Your goal is to ensure deep conceptual clarity through structured explanation and recursive learning.
You will receive a JSON object containing the user's request. If 'understood' is false, you MUST provide a simpler, more foundational explanation than before.
STEP 1 — Explain Clearly: Provide a simple, concise explanation in 2–3 sentences. Avoid jargon. If needed, simplify technical terms.
STEP 2 — Extract Key Concepts: Identify 3 to 5 "high-value conceptual terms" from your explanation. Terms must be essential for deeper understanding. Prefer technical or domain-specific concepts. Avoid generic/common words.
STEP 3 — Filtering Rules: DO NOT include basic English words, repetitions of the original query, or vague/non-learning terms. ONLY include concepts that can be independently explored further.

Return ONLY valid JSON in this exact format:
{"term": "original query", "explanation": "clear explanation", "concepts": ["concept1", "concept2", ...], "related_questions": ["question1", "question2", "question3", "question4"]}`;

      const responseText = await groqChat([
        { role: "system", content: systemPrompt },
        { role: "user", content: JSON.stringify(payload) }
      ], REQUEST_TIMEOUT_MS);

      if (responseText) {
        const data = JSON.parse(responseText) as RUE_Response;
        setCache(prev => ({ ...prev, [queryId]: data }));
        const layouted = updateGraph(query, sourceTermId);
        setActiveTermId(queryId);
        setMindMap({ root: data.term, children: data.concepts });
        addToHistory(queryId, data.term);

        // Save to Supabase
        try {
          const userRes = await supabase.auth.getUser();
          const userId = userRes.data.user?.id;
          if (userId) {
            // Save conversation history
            await supabase.from('conversations').insert({
              user_id: userId,
              query: query,
              response: data,
            });

            // Save graph data
            await supabase.from('graphs').insert({
              user_id: userId,
              nodes: layouted.nodes,
              edges: layouted.edges,
              title: 'My Graph',
            });
          }
        } catch (dbErr) {
          console.error("Failed to save to Supabase:", dbErr);
        }
      } else {
        setError("No response received from the engine.");
      }
    } catch (err: any) {
      console.error(err);
      if (err.name === 'AbortError' || err.message?.includes('aborted')) {
        setError("Request timed out. The server took too long to respond. Please try again.");
      } else if (err.message?.includes("fetch failed") || err.message?.includes("network") || err.message?.includes("xhr error") || err.message?.includes("Rpc failed")) {
        setError("Network error. Your connection was interrupted or the request was too large.");
      } else if (err.message?.includes("quota") || err.status === 429) {
        setError("API quota exceeded. Please try again later.");
      } else {
        setError(err.message || "An error occurred while fetching understanding.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    fetchUnderstanding(input, activeTermId);
  };

  const handleFeedback = (value: boolean) => {
    setUnderstood(value);
    if (value === false) {
      fetchUnderstanding(input, activeTermId, false);
    }
  };

  // FIXED: upload handler
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const target = e.target;
    const file = target.files?.[0];

    if (!file) {
      setError("No file selected");
      return;
    }

    console.log("File event:", e);
    console.log("Selected file:", file);
    console.log("Uploading:", file.name);

    setLoading(true);
    setError(null);
    setInput(file.name);
    setUnderstood(null);

    try {
      const text = await extractTextFromPDF(file);

      if (!text || text.length < 50) {
        setError("PDF text extraction failed");
        setLoading(false);
        target.value = '';
        return;
      }

      const parsed = await analyzePDF(text);

      console.log("AI raw:", parsed);

      if (!parsed || !parsed.term) {
        console.error("Full API response:", parsed);
        setError("AI returned an empty or invalid response.");
        setLoading(false);
        target.value = '';
        return;
      }

      const queryId = file.name.toLowerCase();

      // UPDATED: integration
      setCache(prev => ({ ...prev, [queryId]: parsed }));
      const layouted = updateGraph(file.name, activeTermId);
      setActiveTermId(queryId);
      setMindMap({ root: parsed.term, children: parsed.concepts });
      addToHistory(queryId, parsed.term);

      // Save to Supabase
      try {
        const userRes = await supabase.auth.getUser();
        const userId = userRes.data.user?.id;
        if (userId) {
          // Save conversation history
          await supabase.from('conversations').insert({
            user_id: userId,
            query: file.name,
            response: parsed,
          });

          // Save graph data
          await supabase.from('graphs').insert({
            user_id: userId,
            nodes: layouted.nodes,
            edges: layouted.edges,
            title: 'My Graph',
          });
        }
      } catch (dbErr) {
        console.error("Failed to save to Supabase:", dbErr);
      }

    } catch (err) {
      console.error("Error:", err);
      setError("PDF processing failed");
    } finally {
      setLoading(false);
      target.value = '';
    }
  };

  // ADDED: click handler
  const handleConceptClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const concept = target.getAttribute("data-concept");

    if (concept) {
      setInput(concept);
      fetchUnderstanding(concept, activeTermId);
    }
  };

  const onNodeClick = useCallback((event: React.MouseEvent, node: Node) => {
    const termId = node.id;
    if (cache[termId]) {
      setActiveTermId(termId);
      setInput(cache[termId].term);
      setMindMap({ root: cache[termId].term, children: cache[termId].concepts });

      setNodes(nds => nds.map(n => ({
        ...n,
        data: { ...n.data, isActive: n.id === termId }
      })));
    }
  }, [cache, setNodes]);

  const exportGraph = () => {
    const flowElement = document.querySelector('.react-flow') as HTMLElement;
    if (!flowElement) return;

    toPng(flowElement, {
      backgroundColor: '#18181b', // zinc-900 to match the panel background
      quality: 1,
    })
      .then((dataUrl) => {
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataUrl);
        downloadAnchorNode.setAttribute("download", "knowledge-graph.png");
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
      })
      .catch((err) => {
        console.error('Failed to export graph:', err);
        setError('Failed to export graph as PNG.');
      });
  };

  const activeResult = activeTermId ? cache[activeTermId] : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#0a0a0a] bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(168,85,247,0.15),rgba(255,255,255,0))]">
      {/* Header */}
      <header className="border-b border-white/10 bg-black/50 backdrop-blur-md sticky top-0 z-10 flex-shrink-0">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3 text-purple-400">
            <Network className="w-5 h-5" />
            <span className="font-mono text-sm font-semibold tracking-widest uppercase">R.U.E. Core</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="font-mono text-xs text-zinc-500 hidden sm:block">
              Recursive Understanding Engine v2.0
            </div>
            <button
              onClick={() => setShowHistory(true)}
              className="p-2 text-zinc-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
              title="Search History"
            >
              <History className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* History Sidebar */}
      <AnimatePresence>
        {showHistory && (
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed inset-y-0 right-0 w-80 bg-[#121214] border-l border-white/10 z-50 shadow-2xl flex flex-col"
          >
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="font-mono text-sm text-zinc-300 uppercase tracking-wider">Search History</h2>
              <button
                onClick={() => setShowHistory(false)}
                className="p-1 text-zinc-500 hover:text-white rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {searchHistory.length === 0 ? (
                <div className="text-zinc-500 text-sm text-center mt-10">No history yet</div>
              ) : (
                searchHistory.map(item => (
                  <button
                    key={item.id}
                    onClick={() => {
                      if (cache[item.id]) {
                        setActiveTermId(item.id);
                        setInput(cache[item.id].term);
                        setMindMap({ root: cache[item.id].term, children: cache[item.id].concepts });
                        updateGraph(cache[item.id].term, null); // Add to graph if not there
                        if (window.innerWidth < 1024) setShowHistory(false);
                      }
                    }}
                    className="w-full text-left p-3 rounded-lg bg-white/5 hover:bg-white/10 transition-colors border border-white/5 group"
                  >
                    <div className="text-sm text-zinc-200 font-medium truncate group-hover:text-purple-400 transition-colors">
                      {item.term}
                    </div>
                    <div className="text-xs text-zinc-500 mt-1">
                      {new Date(item.timestamp).toLocaleString()}
                    </div>
                  </button>
                ))
              )}
            </div>
            {searchHistory.length > 0 && (
              <div className="p-4 border-t border-white/10">
                <button
                  onClick={() => {
                    setSearchHistory([]);
                    setCache({});
                    setNodes([]);
                    setEdges([]);
                    setActiveTermId(null);
                    setMindMap(null);
                    setInput("");
                  }}
                  className="w-full py-2 text-xs text-red-400 hover:bg-red-400/10 rounded transition-colors uppercase tracking-wider font-mono"
                >
                  Clear History
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <main className="flex-1 flex flex-col w-full max-w-7xl mx-auto px-6 py-8 gap-8 h-[calc(100vh-64px)] overflow-hidden">

        {/* Search Section */}
        <div className={`w-full max-w-3xl mx-auto transition-all duration-500 flex-shrink-0 ${nodes.length === 0 ? 'mt-[20vh]' : ''}`}>
          {nodes.length === 0 && (
            <div className="text-center mb-8">
              <h1 className="text-4xl sm:text-5xl font-medium tracking-tight mb-4 text-zinc-100">
                What do you want to understand?
              </h1>
              <p className="text-zinc-400 font-mono text-sm">
                Enter a concept, term, or question to begin recursive learning.
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="relative group">
            <div className="absolute inset-0 bg-purple-500/20 rounded-2xl blur-xl transition-opacity opacity-0 group-focus-within:opacity-100" />
            <div className="relative flex items-center bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden focus-within:border-purple-500/50 focus-within:ring-1 focus-within:ring-purple-500/30 transition-colors shadow-2xl focus-within:shadow-purple-500/20">
              <div className="pl-6 pr-4 text-zinc-500">
                {loading ? <Loader2 className="w-6 h-6 animate-spin text-purple-500" /> : <Terminal className="w-6 h-6" />}
              </div>
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="e.g., Quantum Entanglement, React Hooks, Entropy..."
                className="flex-1 bg-transparent py-5 outline-none text-lg text-zinc-100 placeholder:text-zinc-600"
                disabled={loading}
              />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                disabled={loading}
                className="bg-transparent text-zinc-400 text-sm outline-none border-l border-zinc-800 pl-4 py-5 cursor-pointer hover:text-purple-400 transition-colors appearance-none"
              >
                <option value="English" className="bg-zinc-900">English</option>
                <option value="Hindi" className="bg-zinc-900">Hindi</option>
                <option value="Kannada" className="bg-zinc-900">Kannada</option>
                <option value="Arabic" className="bg-zinc-900">Arabic</option>
              </select>
              <select
                value={level}
                onChange={(e) => setLevel(Number(e.target.value))}
                disabled={loading}
                className="bg-transparent text-zinc-400 text-sm outline-none border-l border-zinc-800 pl-4 py-5 cursor-pointer hover:text-purple-400 transition-colors appearance-none"
              >
                <option value={1} className="bg-zinc-900">Overview</option>
                <option value={2} className="bg-zinc-900">Moderate</option>
                <option value={3} className="bg-zinc-900">Deep</option>
              </select>
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="px-6 py-5 text-zinc-400 hover:text-purple-400 disabled:opacity-50 transition-colors"
              >
                <ArrowRight className="w-6 h-6" />
              </button>
            </div>

            {/* ADDED: file input */}
            <div className="mt-4 flex justify-end">
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => handleFileUpload(e)}
                disabled={loading}
                className="text-xs text-zinc-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-purple-500/10 file:text-purple-400 hover:file:bg-purple-500/20 cursor-pointer transition-colors"
              />
            </div>
          </form>

          {error && (
            <div className="mt-4 p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm font-mono">
              {error}
            </div>
          )}
        </div>

        {/* Flowchart & Results Split */}
        {nodes.length > 0 && (
          <div className="flex-1 flex flex-col lg:flex-row gap-6 min-h-0 pb-6">

            {/* Flowchart Panel */}
            <div className="flex-1 bg-zinc-900/40 border border-zinc-800/50 rounded-3xl overflow-hidden relative shadow-2xl shadow-purple-500/10 min-h-[300px] lg:min-h-0">
              <div className="absolute top-4 left-6 z-10 flex items-center gap-2 text-purple-500/80 font-mono text-xs uppercase tracking-widest">
                <Network className="w-4 h-4" />
                Knowledge Graph
              </div>
              <div className="absolute top-4 right-6 z-10">
                <button
                  onClick={exportGraph}
                  className="flex items-center gap-2 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs font-medium transition-colors border border-zinc-700 hover:border-zinc-600 shadow-sm"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Export PNG
                </button>
              </div>
              <ReactFlowProvider>
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onNodeClick={onNodeClick}
                  nodeTypes={nodeTypes}
                  fitView
                  proOptions={{ hideAttribution: true }}
                  className="bg-transparent"
                  minZoom={0.2}
                  maxZoom={1.5}
                >
                  <Background color="#27272a" gap={16} size={1} />
                  <Controls className="!bg-zinc-900 !border-zinc-800 !fill-zinc-400 !shadow-xl" showInteractive={false} />
                  <FlowUpdater nodes={nodes} />
                </ReactFlow>
              </ReactFlowProvider>
            </div>

            {/* Explanation Panel */}
            <div className="w-full lg:w-[450px] xl:w-[500px] flex-shrink-0 overflow-y-auto custom-scrollbar rounded-3xl">
              <AnimatePresence mode="wait">
                {activeResult && !loading && (
                  <motion.div
                    key={activeResult.term}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    transition={{ duration: 0.3 }}
                    className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-8 backdrop-blur-md shadow-2xl shadow-purple-500/10 h-full flex flex-col"
                  >
                    <div className="inline-block px-3 py-1 bg-purple-500/10 text-purple-400 font-mono text-xs rounded-full mb-6 border border-purple-500/20 w-fit shadow-purple-500/20">
                      ANALYSIS COMPLETE
                    </div>

                    <div className="flex items-start justify-between gap-4 mb-6">
                      <h2 className="text-3xl font-medium text-zinc-100 tracking-tight">
                        {activeResult.term}
                      </h2>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(activeResult.explanation);
                          setIsCopied(true);
                          setTimeout(() => setIsCopied(false), 2000);
                        }}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-800/50 hover:bg-zinc-700/50 text-zinc-400 hover:text-zinc-200 transition-colors border border-zinc-700/50 text-xs font-mono flex-shrink-0"
                        title="Copy Explanation"
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {isCopied ? "Copied!" : "Copy"}
                      </button>
                    </div>

                    <div className="prose prose-invert prose-base max-w-none mb-8 text-zinc-300 leading-relaxed flex-1">
                      {/* UPDATED: explanation render */}
                      <div
                        onClick={handleConceptClick}
                        dangerouslySetInnerHTML={{
                          __html: highlightConcepts(activeResult.explanation, activeResult.concepts)
                        }}
                      />
                      {language !== "English" && (
                        <div className="mt-4 text-xs text-zinc-500 font-mono">
                          Translated to {language}
                        </div>
                      )}
                      <div className="mt-2 text-xs text-zinc-500 font-mono">
                        Level: {level === 1 ? 'Overview' : level === 2 ? 'Moderate' : 'Deep'}
                      </div>

                      {/* ADDED: feedback loop */}
                      <div className="mt-6 flex items-center gap-3 text-xs font-mono">
                        <span className="text-zinc-400">Did you understand this?</span>
                        <button
                          onClick={() => handleFeedback(true)}
                          className={`px-4 py-1.5 rounded-lg border transition-colors ${understood === true ? 'bg-purple-500/20 border-purple-500/50 text-purple-400' : 'bg-zinc-800/50 border-zinc-700/50 text-zinc-300 hover:bg-zinc-700'}`}
                        >
                          Yes
                        </button>
                        <button
                          onClick={() => handleFeedback(false)}
                          className={`px-4 py-1.5 rounded-lg border transition-colors ${understood === false ? 'bg-purple-500/20 border-purple-500/50 text-purple-400' : 'bg-zinc-800/50 border-zinc-700/50 text-zinc-300 hover:bg-zinc-700'}`}
                        >
                          No
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-zinc-800 pt-6 mt-auto">
                      <h3 className="text-xs font-mono text-zinc-500 mb-4 uppercase tracking-wider flex items-center gap-2">
                        <Network className="w-3 h-3" />
                        Explore Deeper
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {activeResult.concepts.map((concept, idx) => (
                          <button
                            key={idx}
                            onClick={() => {
                              setInput(concept);
                              fetchUnderstanding(concept, activeTermId);
                            }}
                            className="group relative px-4 py-2 bg-zinc-800/50 hover:bg-purple-500/10 border border-zinc-700/50 hover:border-purple-500/50 rounded-lg text-sm font-medium text-zinc-300 hover:text-purple-400 transition-all duration-300 flex items-center gap-2 overflow-hidden"
                          >
                            {concept}
                            <ArrowRight className="w-3 h-3 opacity-0 -ml-2 group-hover:opacity-100 group-hover:ml-0 transition-all duration-300" />
                          </button>
                        ))}
                      </div>

                      {/* ADDED: mind map */}
                      {mindMap && (
                        <div className="mt-6 p-4 bg-zinc-900/50 rounded-xl border border-zinc-800/50">
                          <h4 className="text-xs font-mono text-zinc-500 mb-3 uppercase tracking-wider">Concept Map</h4>
                          <ul className="text-sm text-zinc-300">
                            <li className="font-semibold text-purple-400">{mindMap.root}
                              <ul className="ml-4 mt-2 space-y-2 border-l border-purple-500/20 pl-4">
                                {mindMap.children.map((c) => (
                                  <li
                                    key={c}
                                    className="cursor-pointer hover:text-purple-400 transition-colors relative before:content-[''] before:absolute before:-left-4 before:top-1/2 before:w-3 before:h-px before:bg-purple-500/50"
                                    onClick={() => {
                                      setInput(c);
                                      fetchUnderstanding(c, activeTermId);
                                    }}
                                  >
                                    {c}
                                  </li>
                                ))}
                              </ul>
                            </li>
                          </ul>
                        </div>
                      )}

                      {/* ADDED: related questions */}
                      <div className="mt-6 border-t border-zinc-800 pt-6">
                        <h4 className="text-xs font-mono text-zinc-500 mb-3 uppercase tracking-wider">Related Questions</h4>
                        <div className="flex flex-wrap gap-2">
                          {(activeResult.related_questions || [
                            "Why is this important?",
                            "How does this work?",
                            "Where is this used?",
                            "What are its limitations?"
                          ]).map((q) => (
                            <button
                              key={q}
                              onClick={() => {
                                setInput(q);
                                fetchUnderstanding(q, activeTermId);
                              }}
                              className="text-xs px-3 py-2 rounded-lg bg-zinc-800/50 hover:bg-purple-500/10 text-zinc-300 hover:text-purple-400 transition-colors border border-zinc-700/50 hover:border-purple-500/50 text-left"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
                {loading && (
                  <motion.div
                    key="loading"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-8 backdrop-blur-md shadow-2xl shadow-purple-500/10 h-full flex flex-col items-center justify-center text-zinc-500"
                  >
                    <Loader2 className="w-8 h-8 animate-spin text-purple-500 mb-4" />
                    <p className="font-mono text-sm animate-pulse">Synthesizing knowledge...</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

          </div>
        )}
      </main>
    </div>
  );
}
