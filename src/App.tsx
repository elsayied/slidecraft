import { useState, useEffect, useRef } from "react";
import Editor from "@monaco-editor/react";
import JSZip from "jszip";
import {
  Download,
  FileText,
  Columns,
  Layout,
  Sparkles,
  Layers,
  Info,
  Eye,
  EyeOff,
  RefreshCw,
  Image as ImageIcon,
  Trash2,
  Bold,
  Settings,
  Undo,
  Redo,
  Italic,
  Heading1,
  Heading2,
  List,
  Link,
  Code,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  PanelRight,
  Zap,
  Search,
  Paperclip,
  Upload,
  X,
  Video
} from "lucide-react";
import mermaid from "mermaid";
import "./App.css";
import { parseMarkdownToSlides, generatePptx, SlideData } from "./utils/pptxGenerator";

const STARTER_MARKDOWN = `# SlideCraft: Markdown to PPTX
- SlideCraft runs entirely local and offline!
- Simply write Markdown on the left, and preview slides on the right.
- This slide is using the standard single-column layout.
- You can adjust indentation of list items:
  - Sub-bullet level 1
    - Sub-bullet level 2

---
<!-- layout: split -->
# Multi-Column Presentations
- You can create columns with a split layout directive!
- The directive is \`<!-- layout: split -->\` at the start of a slide.
- Anything before the divider is rendered in the left column.
::: right
# This is the Right Column
- The \`::: right\` marker tells SlideCraft where the right column starts.
- Standard lists here go into the right side automatically.
- Close it or switch back if needed using the \`:::\` delimiter.
:::

---
# Designing Beautiful Slides
- Keep text concise for maximum impact.
- Use bullet points for readability.
- Click the "Download PPTX" button above to download your presentation as a native PPTX file!
- Perfect for offline editing and presentation.
`;

const FONTS = ["Calibri", "Arial", "Georgia", "Courier New", "Trebuchet MS", "Verdana", "Times New Roman"];

const PRESET_COLORS = [
  { name: "Red", hex: "#EF4444" },
  { name: "Blue", hex: "#3B82F6" },
  { name: "Green", hex: "#10B981" },
  { name: "Yellow", hex: "#F59E0B" },
  { name: "Purple", hex: "#8B5CF6" },
  { name: "Orange", hex: "#F97316" },
  { name: "White", hex: "#FFFFFF" },
  { name: "Dark Slate", hex: "#1E293B" }
];
const DEFAULT_KEYBINDINGS = {
  bold: "Ctrl+B",
  italic: "Ctrl+H",
  image: "Ctrl+I",
  video: "Ctrl+Shift+V",
  new_slide: "Ctrl+Shift+S",
  split_slide: "Ctrl+Shift+D",
  toggle_ai: "Ctrl+Shift+A",
  command_palette: "Ctrl+P",
  download: "Ctrl+Enter"
};

const parseKeybindingToMonaco = (keyString: string, monaco: any): number => {
  let result = 0;
  if (!keyString) return result;
  const parts = keyString.split("+").map(p => p.trim().toUpperCase());
  
  parts.forEach(part => {
    if (part === "CTRL" || part === "CMD" || part === "COMMAND") {
      result |= monaco.KeyMod.CtrlCmd;
    } else if (part === "SHIFT") {
      result |= monaco.KeyMod.Shift;
    } else if (part === "ALT") {
      result |= monaco.KeyMod.Alt;
    } else if (part === "WIN" || part === "META") {
      result |= monaco.KeyMod.WinCtrl;
    } else {
      const keyCodeName = `Key${part}`;
      if (monaco.KeyCode[keyCodeName] !== undefined) {
        result |= monaco.KeyCode[keyCodeName];
      } else if (monaco.KeyCode[part] !== undefined) {
        result |= monaco.KeyCode[part];
      } else {
        if (part === "ENTER" || part === "RETURN") result |= monaco.KeyCode.Enter;
        else if (part === "SPACE") result |= monaco.KeyCode.Space;
        else if (part === "TAB") result |= monaco.KeyCode.Tab;
        else if (part === "ESCAPE" || part === "ESC") result |= monaco.KeyCode.Escape;
        else if (part === "DELETE" || part === "DEL") result |= monaco.KeyCode.Delete;
        else if (part === "BACKSPACE") result |= monaco.KeyCode.Backspace;
      }
    }
  });
  
  return result;
};

const matchKeybindingEvent = (e: KeyboardEvent, comboString: string): boolean => {
  if (!comboString) return false;
  const parts = comboString.split("+").map(p => p.trim().toUpperCase());
  let matchCtrl = false;
  let matchShift = false;
  let matchAlt = false;
  let matchMeta = false;
  let targetKey = "";
  
  parts.forEach(part => {
    if (part === "CTRL") matchCtrl = true;
    else if (part === "SHIFT") matchShift = true;
    else if (part === "ALT") matchAlt = true;
    else if (part === "META" || part === "CMD") matchMeta = true;
    else targetKey = part;
  });
  
  const eventKey = e.key.toUpperCase();
  
  return (
    (e.ctrlKey === matchCtrl) &&
    (e.shiftKey === matchShift) &&
    (e.altKey === matchAlt) &&
    (e.metaKey === matchMeta) &&
    (eventKey === targetKey || (targetKey === "SPACE" && eventKey === " ") || (targetKey === "ENTER" && eventKey === "ENTER"))
  );
};
// Module-level global render queue to prevent parallel mermaid.render collisions
// which causes the Mermaid state machine to lock up/hang forever.
let mermaidRenderQueue: Promise<any> = Promise.resolve();

const queueMermaidRender = (id: string, text: string): Promise<{ svg: string }> => {
  const renderWithTimeout = (): Promise<{ svg: string }> => {
    return new Promise((resolve, reject) => {
      let completed = false;
      const timeout = setTimeout(() => {
        if (!completed) {
          completed = true;
          reject(new Error("Render timeout (2 seconds)"));
        }
      }, 2000);

      try {
        mermaid.render(id, text)
          .then((res) => {
            if (!completed) {
              completed = true;
              clearTimeout(timeout);
              resolve(res);
            }
          })
          .catch((err) => {
            if (!completed) {
              completed = true;
              clearTimeout(timeout);
              reject(err);
            }
          });
      } catch (e) {
        if (!completed) {
          completed = true;
          clearTimeout(timeout);
          reject(e);
        }
      }
    });
  };

  const nextPromise = mermaidRenderQueue.then(renderWithTimeout, renderWithTimeout);
  mermaidRenderQueue = nextPromise;
  return nextPromise;
};

let monacoDisposables: any[] = [];

function App() {
  const [markdown, setMarkdown] = useState(STARTER_MARKDOWN);
  const [slides, setSlides] = useState<SlideData[]>([]);
  const [fileName, setFileName] = useState("presentation.pptx");
  const [activePreviewIndex, setActivePreviewIndex] = useState(0);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [slideTheme, setSlideTheme] = useState<"light" | "dark">("light");
  const [showSidebar, setShowSidebar] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [showFontDropdown, setShowFontDropdown] = useState(false);
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showAnimationDropdown, setShowAnimationDropdown] = useState(false);
  const [activeMobileTab, setActiveMobileTab] = useState<"editor" | "preview" | "outline">("editor");
  const [mermaidSvgs, setMermaidSvgs] = useState<Record<string, string>>({});
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandSearch, setCommandSearch] = useState("");
  const [selectedCommandIndex, setSelectedCommandIndex] = useState(0);
  const paletteInputRef = useRef<HTMLInputElement>(null);

  // Clipboard Image Store (Base64 data URLs)
  const [images, setImages] = useState<Record<string, string>>({});
  // Local Video Store (Blob URLs)
  const [videos, setVideos] = useState<Record<string, string>>({});

  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);

  // AI Generator state
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [aiProvider, setAiProvider] = useState<"gemini" | "groq">("gemini");
  const [geminiApiKey, setGeminiApiKey] = useState(() => localStorage.getItem("slidecraft_gemini_api_key") || "");
  const [groqApiKey, setGroqApiKey] = useState(() => localStorage.getItem("slidecraft_groq_api_key") || "");
  const [showApiKey, setShowApiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState("gemini-2.5-flash");
  const [groqModel, setGroqModel] = useState("llama-3.3-70b-versatile");
  const [aiPrompt, setAiPrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Model lists fetched from API
  const [geminiModels, setGeminiModels] = useState<string[]>([]);
  const [groqModels, setGroqModels] = useState<string[]>([]);
  const [isSyncingModels, setIsSyncingModels] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<Array<{ id: string; name: string; size: number; type: string; text: string }>>([]);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const docInputRef = useRef<HTMLInputElement>(null);

  const [enableInlineSuggestions, setEnableInlineSuggestions] = useState(() => localStorage.getItem("slidecraft_inline_suggestions") !== "false");
  const [aiImagePrompt, setAiImagePrompt] = useState("");
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [imageGenProvider, setImageGenProvider] = useState<"pollinations" | "cloudflare">(() => 
    (localStorage.getItem("slidecraft_image_gen_provider") as any) || "cloudflare"
  );
  const [cloudflareWorkerUrl, setCloudflareWorkerUrl] = useState(() => 
    localStorage.getItem("slidecraft_cloudflare_worker_url") || "https://image-api-present2.sayied686.workers.dev/"
  );
  const [cloudflareWorkerKey, setCloudflareWorkerKey] = useState(() => 
    localStorage.getItem("slidecraft_cloudflare_worker_key") || ""
  );
  const [pollinationsApiKey, setPollinationsApiKey] = useState(() => 
    localStorage.getItem("slidecraft_pollinations_api_key") || ""
  );

  const [showInlineAiModal, setShowInlineAiModal] = useState(false);
  const [inlineAiPrompt, setInlineAiPrompt] = useState("");
  const [isGeneratingInline, setIsGeneratingInline] = useState(false);
  const [showMediaModal, setShowMediaModal] = useState<"image" | "video" | null>(null);

  const [keybindings, setKeybindings] = useState(() => {
    const saved = localStorage.getItem("slidecraft_keybindings");
    if (saved) {
      try {
        return { ...DEFAULT_KEYBINDINGS, ...JSON.parse(saved) };
      } catch (e) {
        console.error(e);
      }
    }
    return DEFAULT_KEYBINDINGS;
  });

  const [activeRecordingKey, setActiveRecordingKey] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem("slidecraft_keybindings", JSON.stringify(keybindings));
  }, [keybindings]);

  // Recording listener for keybinding customization
  useEffect(() => {
    if (!activeRecordingKey) return;

    const handleRecordKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // If user presses Escape, clear/reset the bind
      if (e.key === "Escape") {
        setKeybindings((prev: typeof DEFAULT_KEYBINDINGS) => ({ ...prev, [activeRecordingKey]: "" }));
        setActiveRecordingKey(null);
        return;
      }

      // Ignore modifier-only keypresses
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
        return;
      }

      const keys: string[] = [];
      if (e.ctrlKey || e.metaKey) keys.push("Ctrl");
      if (e.shiftKey) keys.push("Shift");
      if (e.altKey) keys.push("Alt");

      let keyName = e.key.toUpperCase();
      if (keyName === " ") keyName = "Space";
      if (keyName === "ARROWUP") keyName = "Up";
      if (keyName === "ARROWDOWN") keyName = "Down";
      if (keyName === "ARROWLEFT") keyName = "Left";
      if (keyName === "ARROWRIGHT") keyName = "Right";
      
      keys.push(keyName);

      const combo = keys.join("+");
      setKeybindings((prev: typeof DEFAULT_KEYBINDINGS) => ({ ...prev, [activeRecordingKey]: combo }));
      setActiveRecordingKey(null);
    };

    window.addEventListener("keydown", handleRecordKeyDown, true);
    return () => window.removeEventListener("keydown", handleRecordKeyDown, true);
  }, [activeRecordingKey]);

  const insertTextAtCursor = (text: string) => {
    if (!editorRef.current || !monacoRef.current) return;
    const editor = editorRef.current;
    const selection = editor.getSelection();
    const model = editor.getModel();
    if (!model || !selection) return;

    const range = new monacoRef.current.Range(
      selection.startLineNumber,
      selection.startColumn,
      selection.endLineNumber,
      selection.endColumn
    );
    const textEdit = { identifier: { major: 1, minor: 1 }, range: range, text: text, forceMoveMarkers: true };
    editor.executeEdits("insert-block", [textEdit]);
    editor.focus();
  };
  
  const enableInlineSuggestionsRef = useRef(enableInlineSuggestions);
  const aiProviderRef = useRef(aiProvider);
  const geminiApiKeyRef = useRef(geminiApiKey);
  const groqApiKeyRef = useRef(groqApiKey);
  const geminiModelRef = useRef(geminiModel);
  const groqModelRef = useRef(groqModel);

  useEffect(() => {
    enableInlineSuggestionsRef.current = enableInlineSuggestions;
  }, [enableInlineSuggestions]);

  useEffect(() => {
    aiProviderRef.current = aiProvider;
  }, [aiProvider]);

  useEffect(() => {
    geminiApiKeyRef.current = geminiApiKey;
  }, [geminiApiKey]);

  useEffect(() => {
    groqApiKeyRef.current = groqApiKey;
  }, [groqApiKey]);

  useEffect(() => {
    geminiModelRef.current = geminiModel;
  }, [geminiModel]);

  useEffect(() => {
    groqModelRef.current = groqModel;
  }, [groqModel]);

  // Pre-defined fallback models
  const KNOWN_GEMINI_MODELS = [
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-1.5-flash",
    "gemini-1.5-pro",
    "gemini-2.0-flash-exp"
  ];
  const KNOWN_GROQ_MODELS = [
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
    "mixtral-8x7b-32768",
    "gemma2-9b-it",
    "deepseek-r1-distill-llama-70b",
    "deepseek-r1-distill-qwen-32b"
  ];

  // Persist API keys
  useEffect(() => {
    localStorage.setItem("slidecraft_gemini_api_key", geminiApiKey);
  }, [geminiApiKey]);

  useEffect(() => {
    localStorage.setItem("slidecraft_groq_api_key", groqApiKey);
  }, [groqApiKey]);

  // Synchronize available models from live API
  const syncModels = async () => {
    const key = aiProvider === "gemini" ? geminiApiKey : groqApiKey;
    if (!key) {
      setAiError("Please enter an API Key first.");
      return;
    }

    setIsSyncingModels(true);
    setAiError(null);

    try {
      if (aiProvider === "gemini") {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${key}`
        );
        if (!response.ok) {
          throw new Error(`Gemini API returned status ${response.status}`);
        }
        const data = await response.json();
        const list = data.models
          ? data.models
              .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
              .map((m: any) => m.name.replace(/^models\//, ""))
          : [];
        setGeminiModels(list);
      } else {
        const response = await fetch("https://api.groq.com/openai/v1/models", {
          headers: {
            Authorization: `Bearer ${key}`,
          },
        });
        if (!response.ok) {
          throw new Error(`Groq API returned status ${response.status}`);
        }
        const data = await response.json();
        const list = data.data ? data.data.map((m: any) => m.id) : [];
        setGroqModels(list);
      }
    } catch (err: any) {
      console.error(err);
      setAiError(`Failed to fetch models: ${err.message}`);
    } finally {
      setIsSyncingModels(false);
    }
  };

  // Generate presentation slides
  const handleAiGenerate = async (mode: "replace" | "append") => {
    const key = aiProvider === "gemini" ? geminiApiKey : groqApiKey;
    const model = aiProvider === "gemini" ? geminiModel : groqModel;

    if (!key) {
      setAiError("API Key is required to generate presentation.");
      return;
    }
    if (!aiPrompt.trim()) {
      setAiError("Please enter a prompt or topic description.");
      return;
    }

    setIsGenerating(true);
    setAiError(null);

    const contextText = getAttachedContextText();
    const contextPrompt = contextText 
      ? `\n\n=== SOURCE DOCUMENT CONTEXT (RELY EXCLUSIVELY ON THIS MATERIAL FOR THE PRESENTATION FACTS & CONTENT) ===\n${contextText}\n================================`
      : "";

    const SYSTEM_PROMPT = `You are a professional presentation designer for "SlideCraft", a markdown-based presentation slide generator.
Generate slides strictly using the following Markdown syntax rules:
1. Divide slides using "---" on its own line.
2. The slide title must be a Header 1 (e.g. "# Slide Title"). Do not use H2/H3 for titles.
3. Use bullet points starting with "- " or "* " for list items.
4. Support layout split:
   - To make a two-column slide, start the slide with the line: <!-- layout: split -->
   - Write content for the left column.
   - Insert "::: right" on its own line to switch to the right column.
   - Write content for the right column.
   - End the split layout with ":::" on its own line.
5. You may include triple backtick code blocks with language "mermaid" (e.g. \`\`\`mermaid ... \`\`\`) to render infographics or diagrams on slides if requested or relevant to the slide content. All Mermaid node labels containing spaces, hyphens, or special characters MUST be enclosed in double quotes (e.g., A("My Label") or B["Another Label"]) to prevent syntax errors. Do not include any other code blocks or raw HTML. Return ONLY the raw markdown of the presentation. Do not add introductory or concluding remarks. Just start with the first slide title.`;

    try {
      let resultText = "";

      if (aiProvider === "gemini") {
        const fullModelName = model.startsWith("models/") ? model : `models/${model}`;
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${fullModelName}:generateContent?key=${key}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: `${SYSTEM_PROMPT}${contextPrompt}\n\nUser request: Create a presentation about: ${aiPrompt}`,
                    },
                  ],
                },
              ],
            }),
          }
        );

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error?.message || `Gemini API returned status ${response.status}`);
        }

        const data = await response.json();
        resultText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
      } else {
        // Groq API call
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: model,
            messages: [
              {
                role: "system",
                content: SYSTEM_PROMPT + contextPrompt,
              },
              {
                role: "user",
                content: `Create a presentation about: ${aiPrompt}`,
              },
            ],
            temperature: 0.7,
          }),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error?.message || `Groq API returned status ${response.status}`);
        }

        const data = await response.json();
        resultText = data.choices?.[0]?.message?.content || "";
      }

      // Cleanup code fences
      let cleanedText = resultText.trim();
      if (cleanedText.startsWith("```markdown")) {
        cleanedText = cleanedText.replace(/^```markdown\s*/, "").replace(/\s*```$/, "");
      } else if (cleanedText.startsWith("```")) {
        cleanedText = cleanedText.replace(/^```\s*/, "").replace(/\s*```$/, "");
      }

      if (mode === "replace") {
        setMarkdown(cleanedText);
      } else {
        setMarkdown((prev) => prev + (prev.endsWith("\n") ? "" : "\n") + "---\n" + cleanedText);
      }

      setAiPrompt("");
    } catch (err: any) {
      console.error(err);
      setAiError(err.message || "An error occurred during slide generation.");
    } finally {
      setIsGenerating(false);
    }
  };

  const getAttachedContextText = () => {
    if (attachedFiles.length === 0) return "";
    return attachedFiles.map(f => `--- START FILE: ${f.name} ---\n${f.text}\n--- END FILE: ${f.name} ---`).join("\n\n");
  };

  const parseRangeString = (rangeStr: string, maxPages: number): Set<number> => {
    const pages = new Set<number>();
    const cleaned = rangeStr.trim();
    if (!cleaned) return pages;

    const parts = cleaned.split(",");
    for (const part of parts) {
      const trimmedPart = part.trim();
      if (trimmedPart.includes("-")) {
        const [startStr, endStr] = trimmedPart.split("-");
        const start = parseInt(startStr, 10);
        const end = parseInt(endStr, 10);
        if (!isNaN(start) && !isNaN(end)) {
          const s = Math.min(start, end);
          const e = Math.max(start, end);
          for (let p = s; p <= e; p++) {
            if (p >= 1 && p <= maxPages) {
              pages.add(p);
            }
          }
        }
      } else {
        const pageNum = parseInt(trimmedPart, 10);
        if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= maxPages) {
          pages.add(pageNum);
        }
      }
    }
    return pages;
  };

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    
    setIsParsingFile(true);
    setAiError(null);
    
    const newFiles = [...attachedFiles];
    
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const fileId = `doc-${Date.now()}-${i}`;
      
      try {
        let extractedText = "";
        let rangeStr = "";

        if (file.type === "application/pdf" || file.name.endsWith(".pdf") || file.type === "application/vnd.openxmlformats-officedocument.presentationml.presentation" || file.name.endsWith(".pptx")) {
          const fileTypeLabel = file.name.endsWith(".pdf") ? "pages" : "slides";
          const userRange = prompt(
            `Extract text from "${file.name}"\n\nEnter the range of ${fileTypeLabel} you want to import:\nExamples: "1-3", "2, 4, 5-7"\n\nOr leave empty to import all:`, 
            ""
          );
          if (userRange === null) {
            // User cancelled
            continue;
          }
          rangeStr = userRange;
        }
        
        if (file.type === "application/pdf" || file.name.endsWith(".pdf")) {
          const buffer = await file.arrayBuffer();
          extractedText = await extractTextFromPdf(buffer, rangeStr);
        } else if (file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || file.name.endsWith(".docx")) {
          const buffer = await file.arrayBuffer();
          extractedText = await extractTextFromDocx(buffer);
        } else if (file.type === "application/vnd.openxmlformats-officedocument.presentationml.presentation" || file.name.endsWith(".pptx")) {
          const buffer = await file.arrayBuffer();
          extractedText = await extractTextFromPptx(buffer, rangeStr);
        } else {
          extractedText = await extractTextFromTxt(file);
        }
        
        newFiles.push({
          id: fileId,
          name: file.name,
          size: file.size,
          type: file.type || "text/plain",
          text: extractedText
        });
      } catch (err: any) {
        console.error(err);
        setAiError(`Failed to parse document "${file.name}": ${err.message || err}`);
      }
    }
    
    setAttachedFiles(newFiles);
    setIsParsingFile(false);
    
    if (docInputRef.current) {
      docInputRef.current.value = "";
    }
  };

  const removeAttachedFile = (id: string) => {
    setAttachedFiles(prev => prev.filter(f => f.id !== id));
  };

  const extractTextFromPdf = async (arrayBuffer: ArrayBuffer, rangeStr: string = ""): Promise<string> => {
    const pdfjsLib = (window as any).pdfjsLib;
    if (!pdfjsLib) {
      throw new Error("PDF parser library CDN failed to load. Please check your internet connection.");
    }
    
    pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js";
    
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
    const pdf = await loadingTask.promise;
    
    const pagesToExtract = parseRangeString(rangeStr, pdf.numPages);
    let fullText = "";
    
    for (let i = 1; i <= pdf.numPages; i++) {
      if (pagesToExtract.size > 0 && !pagesToExtract.has(i)) {
        continue;
      }
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items.map((item: any) => item.str).join(" ");
      fullText += `[Page ${i}]\n${pageText}\n`;
    }
    
    return fullText;
  };

  const extractTextFromDocx = async (arrayBuffer: ArrayBuffer): Promise<string> => {
    const mammoth = (window as any).mammoth;
    if (!mammoth) {
      throw new Error("Word document parser library CDN failed to load. Please check your internet connection.");
    }
    
    const result = await mammoth.extractRawText({ arrayBuffer });
    return result.value;
  };

  const extractTextFromPptx = async (arrayBuffer: ArrayBuffer, rangeStr: string = ""): Promise<string> => {
    const zip = await JSZip.loadAsync(arrayBuffer);
    const slideFiles: Array<{ name: string; num: number }> = [];
    
    zip.forEach((relativePath) => {
      const match = relativePath.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      if (match) {
        slideFiles.push({ name: relativePath, num: parseInt(match[1], 10) });
      }
    });
    
    slideFiles.sort((a, b) => a.num - b.num);
    const slidesToExtract = parseRangeString(rangeStr, slideFiles.length);
    
    let fullText = "";
    const parser = new DOMParser();
    
    for (const slide of slideFiles) {
      if (slidesToExtract.size > 0 && !slidesToExtract.has(slide.num)) {
        continue;
      }
      const xmlText = await zip.file(slide.name)?.async("string");
      if (!xmlText) continue;
      
      const xmlDoc = parser.parseFromString(xmlText, "text/xml");
      const textElements = xmlDoc.getElementsByTagName("a:t");
      const slideText = Array.from(textElements)
        .map(el => el.textContent || "")
        .filter(text => text.trim().length > 0)
        .join(" ");
        
      fullText += `--- SLIDE ${slide.num} ---\n${slideText}\n\n`;
    }
    
    return fullText;
  };

  const extractTextFromTxt = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target?.result as string);
      reader.onerror = () => reject(new Error("Failed to read text file."));
      reader.readAsText(file);
    });
  };

  const handleAiGenerateInfographic = async () => {
    const key = aiProvider === "gemini" ? geminiApiKey : groqApiKey;
    const model = aiProvider === "gemini" ? geminiModel : groqModel;
    
    if (!key) {
      setAiError("API Key is required to generate infographic.");
      return;
    }
    if (!aiPrompt.trim()) {
      setAiError("Please describe the diagram/flowchart you want to generate in the text box.");
      return;
    }

    setIsGenerating(true);
    setAiError(null);

    const contextText = getAttachedContextText();
    const contextPrompt = contextText 
      ? `\n\n=== SOURCE DOCUMENT CONTEXT ===\n${contextText}\n================================`
      : "";

    const INFOGRAPHIC_SYSTEM_PROMPT = `You are a professional systems designer.
Generate a clean, correct, and self-contained Mermaid.js diagram code block based on the user's description.
Support Mermaid types: graph (flowcharts), sequenceDiagram, classDiagram, stateDiagram-v2, erDiagram, gantt, pie, gitGraph.
CRITICAL syntax requirement: All Mermaid node labels containing spaces, hyphens, parentheses, or special characters MUST be enclosed in double quotes (e.g., A("Label Text") or B["Node Label"]) to avoid parser syntax crashes.
Format your response EXACTLY as a markdown code block starting with \`\`\`mermaid and ending with \`\`\`.
Do not add any introductory, explanation, or concluding text. Just return the raw code block.`;

    try {
      let resultText = "";

      if (aiProvider === "gemini") {
        const fullModelName = model.startsWith("models/") ? model : `models/${model}`;
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${fullModelName}:generateContent?key=${key}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: `${INFOGRAPHIC_SYSTEM_PROMPT}${contextPrompt}\n\nUser request: Generate a diagram for: ${aiPrompt}`,
                    },
                  ],
                },
              ],
            }),
          }
        );

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error?.message || `Gemini API returned status ${response.status}`);
        }

        const data = await response.json();
        resultText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
      } else {
        // Groq API call
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model: model,
            messages: [
              {
                role: "system",
                content: INFOGRAPHIC_SYSTEM_PROMPT + contextPrompt,
              },
              {
                role: "user",
                content: `Generate a diagram for: ${aiPrompt}`,
              },
            ],
          }),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error?.message || `Groq API returned status ${response.status}`);
        }

        const data = await response.json();
        resultText = data.choices?.[0]?.message?.content || "";
      }

      // Clean result text to extract only the mermaid block
      const mermaidMatch = resultText.match(/(```mermaid[\s\S]*?```)/i);
      const finalBlock = mermaidMatch ? mermaidMatch[1] : `\`\`\`mermaid\ngraph TD\n  A[Start] --> B[Error: Failed to parse output]\n\`\`\``;

      // Insert at Monaco editor cursor
      if (editorRef.current && monacoRef.current) {
        const editor = editorRef.current;
        const selection = editor.getSelection();
        const range = new monacoRef.current.Range(
          selection.startLineNumber,
          selection.startColumn,
          selection.endLineNumber,
          selection.endColumn
        );
        const textEdit = { identifier: { major: 1, minor: 1 }, range: range, text: `\n${finalBlock}\n`, forceMoveMarkers: true };
        editor.executeEdits("ai-diagram-source", [textEdit]);
        editor.focus();
      } else {
        setMarkdown(prev => prev + `\n${finalBlock}\n`);
      }

      setAiPrompt("");
    } catch (err: any) {
      console.error(err);
      setAiError(err.message || "Failed to generate infographic diagram.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleInlineAiGenerate = async () => {
    if (!inlineAiPrompt.trim()) return;
    
    const key = aiProvider === "gemini" ? geminiApiKey : groqApiKey;
    const model = aiProvider === "gemini" ? geminiModel : groqModel;

    if (!key) {
      alert("Please configure your AI API Key in the settings first.");
      return;
    }

    setIsGeneratingInline(true);
    try {
      let generatedText = "";
      const systemInstruction = `You are a professional presentation design assistant. Generate raw markdown content (bullet points, split columns, tables, or text blocks) as requested by the user. Return ONLY the raw markdown content without any markdown code fences, headers, or chat preamble. Just output the content directly.`;

      if (aiProvider === "gemini") {
        const fullModelName = model.startsWith("models/") ? model : `models/${model}`;
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${fullModelName}:generateContent?key=${key}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: `${systemInstruction}\n\nUser Prompt: ${inlineAiPrompt}`,
                    },
                  ],
                },
              ],
            }),
          }
        );

        if (!response.ok) {
          throw new Error(`Gemini API returned status ${response.status}`);
        }
        const data = await response.json();
        generatedText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
      } else {
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model: model,
            messages: [
              { role: "system", content: systemInstruction },
              { role: "user", content: inlineAiPrompt }
            ]
          }),
        });

        if (!response.ok) {
          throw new Error(`Groq API returned status ${response.status}`);
        }
        const data = await response.json();
        generatedText = data.choices?.[0]?.message?.content || "";
      }

      // Clean up markdown block wraps if the model returned them anyway
      let cleaned = generatedText.trim();
      if (cleaned.startsWith("```")) {
        cleaned = cleaned.replace(/^```[a-zA-Z]*\n/, "").replace(/\n```$/, "");
      }

      // Insert at the editor cursor!
      insertTextAtCursor(cleaned);
      setShowInlineAiModal(false);
      setInlineAiPrompt("");
    } catch (err: any) {
      console.error(err);
      alert(`Inline generation failed: ${err.message}`);
    } finally {
      setIsGeneratingInline(false);
    }
  };

  const handleGenerateAiImage = async () => {
    if (!aiImagePrompt.trim()) return;
    
    setIsGeneratingImage(true);
    setAiError(null);
    
    try {
      let response: Response;
      
      if (imageGenProvider === "cloudflare" && cloudflareWorkerUrl.trim()) {
        const headers: Record<string, string> = {
          "Content-Type": "application/json"
        };
        if (cloudflareWorkerKey.trim()) {
          headers["Authorization"] = `Bearer ${cloudflareWorkerKey.trim()}`;
        }
        
        response = await fetch(cloudflareWorkerUrl.trim(), {
          method: "POST",
          headers: headers,
          body: JSON.stringify({ prompt: aiImagePrompt })
        });
      } else {
        const imageUrl = `https://gen.pollinations.ai/image/${encodeURIComponent(aiImagePrompt)}?model=flux&width=1024&height=768&nologo=true`;
        const headers: Record<string, string> = {};
        if (pollinationsApiKey.trim()) {
          headers["Authorization"] = `Bearer ${pollinationsApiKey.trim()}`;
        }
        response = await fetch(imageUrl, {
          method: "GET",
          headers: headers
        });
      }
      
      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(`Failed to generate image (status ${response.status}): ${errorText || "Server error"}`);
      }
      
      const blob = await response.blob();
      const reader = new FileReader();
      
      reader.onloadend = () => {
        const base64data = reader.result as string;
        const imgId = `gen-img-${Date.now()}`;
        
        setImages(prev => ({ ...prev, [imgId]: base64data }));
        
        if (editorRef.current && monacoRef.current) {
          const editor = editorRef.current;
          const selection = editor.getSelection();
          const range = new monacoRef.current.Range(
            selection.startLineNumber,
            selection.startColumn,
            selection.endLineNumber,
            selection.endColumn
          );
          
          const textEdit = {
            identifier: { major: 1, minor: 1 },
            range: range,
            text: `\n![${aiImagePrompt}](${imgId})\n`,
            forceMoveMarkers: true
          };
          
          editor.executeEdits("ai-image-source", [textEdit]);
          editor.focus();
        }
        
        setAiImagePrompt("");
      };
      
      reader.onerror = () => {
        throw new Error("Failed to read generated image buffer.");
      };
      
      reader.readAsDataURL(blob);
    } catch (err: any) {
      console.error(err);
      setAiError(err.message || "Failed to generate AI image.");
    } finally {
      setIsGeneratingImage(false);
    }
  };

  useEffect(() => {
    const parsed = parseMarkdownToSlides(markdown);
    setSlides(parsed);
  }, [markdown]);

  useEffect(() => {
    mermaid.initialize({
      startOnLoad: true,
      theme: slideTheme === "dark" ? "dark" : "default",
      securityLevel: "loose",
    });
  }, [slideTheme]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest(".menu-dropdown-container")) {
        setActiveDropdown(null);
        setShowFontDropdown(false);
        setShowColorDropdown(false);
        setShowAnimationDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Global keydown handler to intercept customized keyboard shortcuts
  useEffect(() => {
    const handleGlobalKeys = (e: KeyboardEvent) => {
      // 1. Toggle Command Palette
      if (matchKeybindingEvent(e, keybindings.command_palette)) {
        e.preventDefault();
        setShowCommandPalette(prev => !prev);
        setCommandSearch("");
        setSelectedCommandIndex(0);
      }
      // 2. Download presentation
      if (matchKeybindingEvent(e, keybindings.download)) {
        e.preventDefault();
        handleDownload();
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [keybindings]);



  const handleDownload = () => {
    const exportName = fileName.endsWith(".pptx") ? fileName : `${fileName}.pptx`;
    generatePptx(markdown, exportName, images, slideTheme, mermaidSvgs);
  };

  const getSlideLineNumbers = (text: string) => {
    const lines = text.split("\n");
    const slideLineIndices: number[] = [];

    // First slide starts at line 1
    slideLineIndices.push(1);

    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim() === "---") {
        slideLineIndices.push(i + 2);
      }
    }
    return slideLineIndices;
  };

  const insertTemplate = (templateType: "slide" | "split") => {
    const separator = markdown.endsWith("\n") ? "" : "\n";
    let textToInsert = "";

    if (templateType === "slide") {
      textToInsert = `${separator}---\n# New Slide Title\n- Bullet point 1\n- Bullet point 2\n`;
    } else {
      textToInsert = `${separator}---\n<!-- layout: split -->\n# Split Layout Slide\n- Left column bullet 1\n- Left column bullet 2\n::: right\n# Right Column Header\n- Right column bullet 1\n- Right column bullet 2\n:::\n`;
    }

    if (editorRef.current && monacoRef.current) {
      const editor = editorRef.current;
      const selection = editor.getSelection();
      const range = new monacoRef.current.Range(
        selection.startLineNumber,
        selection.startColumn,
        selection.endLineNumber,
        selection.endColumn
      );
      const textEdit = { identifier: { major: 1, minor: 1 }, range: range, text: textToInsert, forceMoveMarkers: true };
      editor.executeEdits("template-source", [textEdit]);
      editor.focus();
    } else {
      setMarkdown((prev) => prev + textToInsert);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const file = files[0];
      const altText = "Uploaded Image";
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        const imgId = `pasted-img-${Date.now()}`;

        // Save base64 image data URL in state
        setImages((prev) => ({ ...prev, [imgId]: base64 }));

        // Insert tag at current cursor position in Monaco
        insertTextAtCursor(`\n![${altText}](${imgId})\n`);
        setShowMediaModal(null);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const file = files[0];
      const videoId = `video-${Date.now()}`;
      const videoUrl = URL.createObjectURL(file);

      // Save blob URL in state
      setVideos((prev) => ({ ...prev, [videoId]: videoUrl }));

      // Insert tag at current cursor position in Monaco
      insertTextAtCursor(`\n![video](${videoId})\n`);
      setShowMediaModal(null);
    }
  };

  const registerCustomKeybindings = (editor: any, monaco: any) => {
    // 1. Clear any previous disposables
    monacoDisposables.forEach((d) => {
      try {
        d.dispose();
      } catch (e) {
        console.error("Failed to dispose monaco element:", e);
      }
    });
    monacoDisposables = [];

    // 2. Register Inline AI Completions Provider
    const inlineProvider = monaco.languages.registerInlineCompletionsProvider("markdown", {
      provideInlineCompletions: async (model: any, position: any, _context: any, token: any) => {
        if (!enableInlineSuggestionsRef.current) {
          return { suggestions: [] };
        }

        const key = aiProviderRef.current === "gemini" ? geminiApiKeyRef.current : groqApiKeyRef.current;
        if (!key) return { suggestions: [] };

        await new Promise((resolve) => setTimeout(resolve, 750));
        if (token.isCancellationRequested) return { suggestions: [] };

        const prefix = model.getValueInRange({
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: position.lineNumber,
          endColumn: position.column
        });
        
        const suffix = model.getValueInRange({
          startLineNumber: position.lineNumber,
          startColumn: position.column,
          endLineNumber: model.getLineCount(),
          endColumn: model.getLineMaxColumn(model.getLineCount())
        });

        if (!prefix.trim()) return { suggestions: [] };

        try {
          let suggestionText = "";
          const provider = aiProviderRef.current;
          const currentModel = provider === "gemini" ? geminiModelRef.current : groqModelRef.current;

          const promptText = `Prefix (before cursor):\n"""\n${prefix}\n"""\n\nSuffix (after cursor):\n"""\n${suffix}\n"""`;

          const SYSTEM = `You are an inline auto-completion assistant for a markdown slide editor.
Generate a short, context-appropriate completion text (1-3 bullet points or text completion) to directly append at the cursor position.
Do NOT repeat any part of the prefix.
Do NOT write markdown code block fences.
Do NOT write explanations or introductions.
Just return the raw text to insert at the cursor.`;

          if (provider === "gemini") {
            const fullModelName = currentModel.startsWith("models/") ? currentModel : `models/${currentModel}`;
            const response = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/${fullModelName}:generateContent?key=${key}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  contents: [
                    {
                      role: "user",
                      parts: [{ text: `${SYSTEM}\n\n${promptText}` }]
                    }
                  ]
                })
              }
            );

            if (!response.ok) throw new Error(`Gemini API error`);
            const data = await response.json();
            suggestionText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
          } else {
            const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${key}`
              },
              body: JSON.stringify({
                model: currentModel,
                messages: [
                  { role: "system", content: SYSTEM },
                  { role: "user", content: promptText }
                ]
              })
            });

            if (!response.ok) throw new Error(`Groq API error`);
            const data = await response.json();
            suggestionText = data.choices?.[0]?.message?.content || "";
          }

          let cleanSuggestion = suggestionText.replace(/^```markdown\s*/i, "").replace(/```$/, "").trim();
          if (!cleanSuggestion) return { suggestions: [] };

          return {
            suggestions: [
              {
                insertText: cleanSuggestion,
                range: new monaco.Range(
                  position.lineNumber,
                  position.column,
                  position.lineNumber,
                  position.column
                )
              }
            ]
          };
        } catch (err) {
          console.error("Inline completion error:", err);
          return { suggestions: [] };
        }
      }
    });
    monacoDisposables.push(inlineProvider);

    // 3. Register Completion Item Provider for "@" trigger
    const atProvider = monaco.languages.registerCompletionItemProvider("markdown", {
      triggerCharacters: ["@"],
      provideCompletionItems: (model: any, position: any) => {
        const lineContent = model.getLineContent(position.lineNumber);
        const textBeforeCursor = lineContent.substring(0, position.column - 1);
        
        const lastAtIdx = textBeforeCursor.lastIndexOf("@");
        if (lastAtIdx === -1) return { suggestions: [] };
        
        const range = new monaco.Range(
          position.lineNumber,
          lastAtIdx + 1,
          position.lineNumber,
          position.column
        );

        const medicalList = [
          { label: "Amoxicillin", detail: "Antibiotic (Penicillin)" },
          { label: "Atorvastatin", detail: "Cholesterol Lowering (Statin)" },
          { label: "Albuterol", detail: "Bronchodilator (Asthma)" },
          { label: "Amlodipine", detail: "Calcium Channel Blocker (BP)" },
          { label: "Azithromycin", detail: "Macrolide Antibiotic" },
          { label: "Metformin", detail: "Antidiabetic (Type 2)" },
          { label: "Lisinopril", detail: "ACE Inhibitor (BP)" },
          { label: "Levothyroxine", detail: "Thyroid Hormone Replacement" },
          { label: "Gabapentin", detail: "Anticonvulsant / Neuropathic Pain" },
          { label: "Ibuprofen", detail: "NSAID (Pain/Inflammation)" },
          { label: "Omeprazole", detail: "Proton Pump Inhibitor (Reflux)" },
          { label: "Losartan", detail: "ARB (Hypertension)" },
          { label: "Metoprolol", detail: "Beta-Blocker (Hypertension/Heart)" },
          { label: "Prednisone", detail: "Corticosteroid (Anti-inflammatory)" },
          { label: "Sertraline", detail: "SSRI Antidepressant" },
          { label: "Hypertension", detail: "High Blood Pressure" },
          { label: "Type 2 Diabetes", detail: "Chronic Metabolic Disease" },
          { label: "Asthma", detail: "Chronic Inflammatory Airway Disease" },
          { label: "Hyperlipidemia", detail: "High Cholesterol Levels" },
          { label: "Rheumatoid Arthritis", detail: "Autoimmune Inflammatory Joint Disease" },
          { label: "Gastroesophageal Reflux", detail: "Acid Reflux / GERD" },
          { label: "Major Depressive Disorder", detail: "Clinical Mental Depression" },
          { label: "Generalized Anxiety Disorder", detail: "Chronic Mental Anxiety" },
          { label: "Chronic Kidney Disease", detail: "Gradual Renal Function Loss" },
          { label: "Atrial Fibrillation", detail: "Irregular Rapid Heart Rhythm" },
          { label: "Hypothyroidism", detail: "Underactive Thyroid Gland" },
          { label: "Pneumonia", detail: "Inflammatory Lung Infection" },
          { label: "Urinary Tract Infection", detail: "Bacterial Infection of Urinary Tract" },
          { label: "Alzheimer's Disease", detail: "Neurodegenerative Dementia" },
          { label: "Parkinson's Disease", detail: "Neurodegenerative Movement Disorder" },
          { label: "Depression", detail: "Mental Health Mood Disorder" },
          { label: "Anxiety Disorder", detail: "Mental Health Disorder" },
          { label: "Schizophrenia", detail: "Mental Health Psychotic Disorder" },
        ];

        const suggestions = medicalList.map(item => ({
          label: item.label,
          kind: monaco.languages.CompletionItemKind.Keyword,
          detail: item.detail,
          insertText: item.label,
          filterText: "@" + item.label,
          range: range
        }));

        return { suggestions };
      }
    });
    monacoDisposables.push(atProvider);

    // 4. Register custom command actions globally
    const cmd1 = monaco.editor.registerCommand("action-trigger-inline-ai", () => {
      setShowInlineAiModal(true);
      setInlineAiPrompt("");
    });
    monacoDisposables.push(cmd1);

    const cmd2 = monaco.editor.registerCommand("action-trigger-upload-image", () => {
      setShowMediaModal("image");
    });
    monacoDisposables.push(cmd2);

    const cmd3 = monaco.editor.registerCommand("action-trigger-upload-video", () => {
      setShowMediaModal("video");
    });
    monacoDisposables.push(cmd3);

    // 5. Register "/" commands provider
    const slashProvider = monaco.languages.registerCompletionItemProvider("markdown", {
      triggerCharacters: ["/"],
      provideCompletionItems: (model: any, position: any) => {
        const lineContent = model.getLineContent(position.lineNumber);
        const textBeforeCursor = lineContent.substring(0, position.column - 1);
        
        const lastSlashIdx = textBeforeCursor.lastIndexOf("/");
        if (lastSlashIdx === -1) return { suggestions: [] };
        
        const range = new monaco.Range(
          position.lineNumber,
          lastSlashIdx + 1,
          position.lineNumber,
          position.column
        );
        
        const suggestions = [
          {
            label: "AI Suggestion (Inline)",
            kind: monaco.languages.CompletionItemKind.Event,
            detail: "Ask AI to generate content inline at cursor",
            insertText: "",
            filterText: "/ai",
            command: { id: "action-trigger-inline-ai", title: "Trigger Inline AI" },
            range: range
          },
          {
            label: "Insert Image Block",
            kind: monaco.languages.CompletionItemKind.File,
            detail: "Upload and insert a local image",
            insertText: "",
            filterText: "/image",
            command: { id: "action-trigger-upload-image", title: "Upload Image" },
            range: range
          },
          {
            label: "Insert Video Block",
            kind: monaco.languages.CompletionItemKind.Video,
            detail: "Upload and insert a local video",
            insertText: "",
            filterText: "/video",
            command: { id: "action-trigger-upload-video", title: "Upload Video" },
            range: range
          }
        ];
        
        return { suggestions };
      }
    });
    monacoDisposables.push(slashProvider);

    // 6. Register customizable editor actions
    const a1 = editor.addAction({
      id: "action-format-bold",
      label: "Format: Bold",
      keybindings: [parseKeybindingToMonaco(keybindings.bold, monaco)],
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.1,
      run: () => insertFormatting("**", "**")
    });
    monacoDisposables.push(a1);

    const a2 = editor.addAction({
      id: "action-format-italic",
      label: "Format: Italic",
      keybindings: [parseKeybindingToMonaco(keybindings.italic, monaco)],
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.2,
      run: () => insertFormatting("*", "*")
    });
    monacoDisposables.push(a2);

    const a3 = editor.addAction({
      id: "action-insert-image-modal",
      label: "Insert Image File...",
      keybindings: [parseKeybindingToMonaco(keybindings.image, monaco)],
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.3,
      run: () => setShowMediaModal("image")
    });
    monacoDisposables.push(a3);

    const a4 = editor.addAction({
      id: "action-insert-video-modal",
      label: "Insert Video File...",
      keybindings: [parseKeybindingToMonaco(keybindings.video, monaco)],
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.4,
      run: () => setShowMediaModal("video")
    });
    monacoDisposables.push(a4);

    const a5 = editor.addAction({
      id: "action-insert-slide",
      label: "Insert Slide: Standard",
      keybindings: [parseKeybindingToMonaco(keybindings.new_slide, monaco)],
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.5,
      run: () => insertTemplate("slide")
    });
    monacoDisposables.push(a5);

    const a6 = editor.addAction({
      id: "action-insert-split",
      label: "Insert Slide: Split Column",
      keybindings: [parseKeybindingToMonaco(keybindings.split_slide, monaco)],
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.6,
      run: () => insertTemplate("split")
    });
    monacoDisposables.push(a6);

    const a7 = editor.addAction({
      id: "action-toggle-ai-panel",
      label: "Toggle AI Assistant Panel",
      keybindings: [parseKeybindingToMonaco(keybindings.toggle_ai, monaco)],
      contextMenuGroupId: "2_navigation",
      contextMenuOrder: 2.1,
      run: () => setShowAiPanel(prev => !prev)
    });
    monacoDisposables.push(a7);

    // 7. Register non-customizable supporting actions
    const a8 = editor.addAction({
      id: "action-format-anim-fade",
      label: "Format: Add Animation (Fade)",
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.7,
      run: () => applyAnimation("fade")
    });
    monacoDisposables.push(a8);

    const a9 = editor.addAction({
      id: "action-insert-column-break",
      label: "Insert: Right Column Break",
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.8,
      run: () => insertColumnSwitcher()
    });
    monacoDisposables.push(a9);
  };

  const handleEditorDidMount = (editor: any, monaco: any) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Find Monaco's textarea DOM node to bind custom paste events
    const textarea = editor.getDomNode()?.querySelector("textarea");
    if (textarea) {
      textarea.addEventListener("paste", (e: ClipboardEvent) => {
        const files = e.clipboardData?.files;
        if (files && files.length > 0) {
          for (let i = 0; i < files.length; i++) {
            if (files[i].type.startsWith("image/")) {
              e.preventDefault();
              e.stopPropagation();
              const file = files[i];
              const altText = prompt("Enter a description/name for this image:", "Pasted Image") || "Pasted Image";
              const reader = new FileReader();
              reader.onload = (event) => {
                const base64 = event.target?.result as string;
                const imgId = `pasted-img-${Date.now()}`;

                setImages((prev) => ({ ...prev, [imgId]: base64 }));

                const selection = editor.getSelection();
                const range = new monaco.Range(
                  selection.startLineNumber,
                  selection.startColumn,
                  selection.endLineNumber,
                  selection.endColumn
                );
                const textEdit = { identifier: { major: 1, minor: 1 }, range: range, text: `\n![${altText}](${imgId})\n`, forceMoveMarkers: true };
                editor.executeEdits("paste-source", [textEdit]);
                editor.focus();
              };
              reader.readAsDataURL(file);
              return;
            }
          }
        }
      });
    }

    // Register all custom keybindings and providers
    registerCustomKeybindings(editor, monaco);
  };

  const insertFormatting = (beforeText: string, afterText: string) => {
    if (!editorRef.current || !monacoRef.current) return;
    const editor = editorRef.current;
    const selection = editor.getSelection();
    const model = editor.getModel();
    if (!model) return;

    const selectedText = model.getValueInRange(selection);
    const formattedText = beforeText + selectedText + afterText;

    const range = new monacoRef.current.Range(
      selection.startLineNumber,
      selection.startColumn,
      selection.endLineNumber,
      selection.endColumn
    );
    const id = { major: 1, minor: 1 };
    const edit = { identifier: id, range: range, text: formattedText, forceMoveMarkers: true };
    editor.executeEdits("format-source", [edit]);

    // Adjust selection to wrap the internal text
    const newStartColumn = selection.startColumn + beforeText.length;
    const newEndColumn = newStartColumn + selectedText.length;
    editor.setSelection(new monacoRef.current.Selection(
      selection.startLineNumber,
      newStartColumn,
      selection.endLineNumber,
      newEndColumn
    ));
    editor.focus();
  };

  const handleUndo = () => {
    if (editorRef.current) {
      editorRef.current.focus();
      editorRef.current.trigger("source", "undo", null);
    }
  };

  const handleRedo = () => {
    if (editorRef.current) {
      editorRef.current.focus();
      editorRef.current.trigger("source", "redo", null);
    }
  };

  const insertColumnSwitcher = () => {
    if (editorRef.current && monacoRef.current) {
      const editor = editorRef.current;
      const selection = editor.getSelection();
      const range = new monacoRef.current.Range(
        selection.startLineNumber,
        selection.startColumn,
        selection.endLineNumber,
        selection.endColumn
      );
      const textEdit = {
        identifier: { major: 1, minor: 1 },
        range: range,
        text: "\n::: right\n# Right Column Header\n- Bullet point\n:::\n",
        forceMoveMarkers: true
      };
      editor.executeEdits("col-source", [textEdit]);
      editor.focus();
    }
  };

  const insertLink = () => {
    const url = prompt("Enter the link URL:", "https://");
    if (url) {
      insertFormatting("[", `](${url})`);
    }
  };

  const insertCodeBlock = () => {
    insertFormatting("```js\n", "\n```");
  };

  const applyFont = (fontName: string) => {
    insertFormatting(`<font face="${fontName}">`, `</font>`);
    setShowFontDropdown(false);
  };

  const applyColor = (colorHex: string) => {
    insertFormatting(`<font color="${colorHex}">`, `</font>`);
    setShowColorDropdown(false);
  };

  const applyAnimation = (type: string) => {
    insertFormatting(`<animate type="${type}">`, `</animate>`);
    setShowAnimationDropdown(false);
  };

  const handleMermaidRendered = (chartText: string, base64Svg: string) => {
    setMermaidSvgs(prev => ({ ...prev, [chartText]: base64Svg }));
  };

  // Dedicated component to render Mermaid diagrams asynchronously and safely
  const MermaidDiagram = ({ chart, id, onRendered }: { chart: string; id: string; onRendered: (chart: string, svg: string) => void }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [error, setError] = useState<string>("");
    const [isRendering, setIsRendering] = useState<boolean>(true);

    useEffect(() => {
      let isCancelled = false;

      const timer = setTimeout(() => {
        const renderChart = async () => {
          if (!containerRef.current || isCancelled) return;
          
          try {
            setError("");
            setIsRendering(true);
            const cleanChart = chart.trim().replace(/^```mermaid\s*/i, "").replace(/\s*```$/, "").trim();
            if (!cleanChart) return;

            const uniqueId = `mermaid-svg-${id}-${Math.random().toString(36).substring(2, 9)}`;
            const { svg: renderedSvg } = await queueMermaidRender(uniqueId, cleanChart);
            
            if (isCancelled) return;
            
            containerRef.current.innerHTML = renderedSvg;
            setIsRendering(false);

            // Convert to base64 SVG URL
            const base64Svg = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(renderedSvg)));
            onRendered(chart, base64Svg);
          } catch (err: any) {
            console.error(err);
            if (!isCancelled) {
              setError(`Failed to parse Mermaid diagram: ${err?.message || err}`);
              setIsRendering(false);
            }
          }
        };

        renderChart();
      }, 500);

      return () => {
        isCancelled = true;
        clearTimeout(timer);
      };
    }, [chart, id]);

    return (
      <div className="w-full my-2 flex flex-col items-center">
        {error && (
          <div className="text-red-500 font-mono text-[10px] bg-red-500/10 p-2 rounded border border-red-500/20 my-1 w-full">
            {error}
          </div>
        )}
        <div
          ref={containerRef}
          className="mermaid-container flex justify-center items-center w-full min-h-[150px] max-h-[80%] rounded border border-slate-800 bg-[#0E0E11] p-2 overflow-auto"
        >
          {isRendering && !error && (
            <div className="animate-pulse text-slate-500 text-[10px] my-1">
              Rendering diagram...
            </div>
          )}
        </div>
      </div>
    );
  };

  const formatText = (text: string) => {
    // 1. Convert markdown bold to HTML strong tags
    let html = text.replace(/\*\*(.*?)\*\*/g, '<strong class="font-bold text-slate-900 bg-yellow-500/10 px-0.5 rounded">$1</strong>');

    // 2. Convert animate tags to custom class structures
    html = html.replace(/<animate type="(.*?)">(.*?)<\/animate>/gi, (_match, type, content) => {
      const animClass = type === "zoom" ? "animate-zoom-in" : type === "fly" ? "animate-fly-in" : "animate-fade-in";
      return `<span class="inline-block ${animClass}">${content}</span>`;
    });

    return <span dangerouslySetInnerHTML={{ __html: html }} />;
  };

  const renderBullet = (bullet: SlideData["leftBullets"][0], idx: number, isSplit: boolean) => {
    const videoMatch = bullet.text.match(/^!\[video\]\((.*?)\)$/i);
    const imgMatch = bullet.text.match(/^!\[(.*?)\]\((.*?)\)$/);
    const isMermaid = bullet.text.startsWith("```mermaid");

    if (videoMatch && videos[videoMatch[1]]) {
      return (
        <li key={idx} className={`list-none pl-0 ml-0 my-1 flex justify-center max-h-[85%] overflow-hidden rounded border p-1 ${
          slideTheme === "dark" ? "border-slate-800 bg-[#141416]" : "border-slate-100 bg-slate-50"
        }`}>
          <video src={videos[videoMatch[1]]} controls className="max-h-48 w-full rounded" />
        </li>
      );
    }

    if (imgMatch && images[imgMatch[2]]) {
      return (
        <li key={idx} className={`list-none pl-0 ml-0 my-1 flex justify-center max-h-[85%] overflow-hidden rounded border p-1 ${
          slideTheme === "dark" ? "border-slate-800 bg-[#141416]" : "border-slate-100 bg-slate-50"
        }`}>
          <img src={images[imgMatch[2]]} alt={imgMatch[1]} className="object-contain max-h-32" />
        </li>
      );
    }

    if (isMermaid) {
      return (
        <li key={idx} className="list-none pl-0 ml-0 my-2 w-full flex justify-center">
          <MermaidDiagram chart={bullet.text} id={`chart-${idx}`} onRendered={handleMermaidRendered} />
        </li>
      );
    }

    return (
      <li
        key={idx}
        style={{ marginLeft: `${bullet.indent * (isSplit ? 12 : 16)}px` }}
        className={`leading-relaxed ${
          slideTheme === "dark" ? "text-slate-300" : "text-slate-700"
        }`}
      >
        {formatText(bullet.text)}
      </li>
    );
  };

  const renderTable = (table?: { headers: string[]; rows: string[][] }) => {
    if (!table || table.rows.length === 0) return null;
    return (
      <div className="overflow-x-auto my-2.5 rounded-md border border-[#2D2D35] bg-[#0A0A0C]/50 shadow-sm max-w-full">
        <table className="w-full text-left text-[10px] border-collapse">
          <thead>
            <tr className={`border-b border-[#2D2D35] ${slideTheme === "dark" ? "bg-[#15151C]" : "bg-slate-50"}`}>
              {table.headers.map((h, i) => (
                <th key={i} className={`px-2.5 py-1.5 font-semibold truncate ${slideTheme === "dark" ? "text-slate-200" : "text-slate-800"}`}>
                  {formatText(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, ri) => (
              <tr 
                key={ri} 
                className={`border-b border-[#1E1E24]/60 last:border-0 hover:bg-[#1E1E28]/20 transition ${
                  ri % 2 === 0 ? (slideTheme === "dark" ? "bg-transparent" : "bg-white") : (slideTheme === "dark" ? "bg-[#0E0E12]/30" : "bg-slate-50/40")
                }`}
              >
                {row.map((cell, ci) => (
                  <td key={ci} className={`px-2.5 py-1 font-sans ${slideTheme === "dark" ? "text-slate-400" : "text-slate-600"}`}>
                    {formatText(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const getCommands = () => [
    { id: "new-pres", category: "File", name: "Create New Presentation", action: () => { if (confirm("Clear current presentation?")) setMarkdown("# New Presentation\n- Bullet 1\n"); } },
    { id: "download", category: "File", name: "Download PowerPoint (PPTX)", shortcut: "Ctrl+Enter", action: handleDownload },
    { id: "ai-config", category: "AI", name: "Configure AI Keys & Custom Models", action: () => setShowSettingsModal(true) },
    { id: "toggle-sidebar", category: "View", name: "Toggle Left Sidebar (File Outline)", action: () => setShowSidebar(!showSidebar) },
    { id: "toggle-preview", category: "View", name: "Toggle Right Panel (Live Preview)", action: () => setShowPreview(!showPreview) },
    { id: "toggle-ai", category: "View", name: "Toggle AI Assistant Drawer", action: () => setShowAiPanel(!showAiPanel) },
    { id: "theme-light", category: "Canvas Theme", name: "Set Canvas Theme to Light", action: () => setSlideTheme("light") },
    { id: "theme-dark", category: "Canvas Theme", name: "Set Canvas Theme to Dark", action: () => setSlideTheme("dark") },
    { id: "insert-slide", category: "Insert", name: "Insert Standard Slide Block", shortcut: "Ctrl+Shift+S", action: () => insertTemplate("slide") },
    { id: "insert-split", category: "Insert", name: "Insert Split Column Slide Block", shortcut: "Ctrl+Shift+D", action: () => insertTemplate("split") },
    { id: "insert-column-break", category: "Insert", name: "Insert Right Column Break", action: insertColumnSwitcher },
    { id: "insert-image", category: "Insert", name: "Insert Image File from Local Storage", shortcut: "Ctrl+I", action: () => document.getElementById("hidden-image-input")?.click() },
    { id: "insert-link", category: "Insert", name: "Insert Link Markdown Syntax", action: insertLink },
    { id: "insert-code", category: "Insert", name: "Insert Code Block", action: insertCodeBlock },
    { id: "format-bold", category: "Format", name: "Apply Bold Formatting", shortcut: "Ctrl+B", action: () => insertFormatting("**", "**") },
    { id: "format-italic", category: "Format", name: "Apply Italic Formatting", action: () => insertFormatting("*", "*") },
    { id: "anim-fade", category: "Animation", name: "Apply Fade In Entrance Animation", action: () => applyAnimation("fade") },
    { id: "anim-zoom", category: "Animation", name: "Apply Zoom In Entrance Animation", action: () => applyAnimation("zoom") },
    { id: "anim-fly", category: "Animation", name: "Apply Fly In Entrance Animation", action: () => applyAnimation("fly") },
    { id: "font-calibri", category: "Font", name: "Set Font Family to Calibri", action: () => applyFont("Calibri") },
    { id: "font-arial", category: "Font", name: "Set Font Family to Arial", action: () => applyFont("Arial") },
    { id: "font-georgia", category: "Font", name: "Set Font Family to Georgia", action: () => applyFont("Georgia") },
    { id: "font-courier", category: "Font", name: "Set Font Family to Courier New", action: () => applyFont("Courier New") },
    { id: "insert-inline-ai", category: "AI", name: "Ask AI Assistant (Generate Inline)", shortcut: "/ai", action: () => { setShowInlineAiModal(true); setInlineAiPrompt(""); } },
    { id: "insert-block-image", category: "Insert", name: "Upload & Insert Image Block", shortcut: "/image", action: () => setShowMediaModal("image") },
    { id: "insert-block-table", category: "Insert", name: "Insert Table Block Structure", shortcut: "/table", action: () => insertTextAtCursor([
      "|  |  |  |",
      "|----------|----------|----------|",
      "|  |  |  |",
      "|  |  |  |",
    ].join("\n")) },
    { id: "insert-block-video", category: "Insert", name: "Upload & Insert Video Block", shortcut: "/video", action: () => setShowMediaModal("video") },
    { id: "help-guide", category: "Help", name: "Open SlideCraft Markdown Syntax Guide", action: () => setShowHelpModal(true) },
    { id: "undo", category: "Edit", name: "Undo Last Change", shortcut: "Ctrl+Z", action: handleUndo },
    { id: "redo", category: "Edit", name: "Redo Last Change", shortcut: "Ctrl+Y", action: handleRedo }
  ];

  const commands = getCommands();
  const filteredCommands = commands.filter(cmd =>
    `${cmd.category} ${cmd.name}`.toLowerCase().includes(commandSearch.toLowerCase())
  );

  // Focus palette input when opened
  useEffect(() => {
    if (showCommandPalette) {
      setTimeout(() => {
        paletteInputRef.current?.focus();
      }, 50);
    }
  }, [showCommandPalette]);

  // Handle command palette keys
  useEffect(() => {
    if (!showCommandPalette) return;

    const handlePaletteKeys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setShowCommandPalette(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedCommandIndex(prev => (prev + 1) % filteredCommands.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedCommandIndex(prev => (prev - 1 + filteredCommands.length) % filteredCommands.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (filteredCommands[selectedCommandIndex]) {
          filteredCommands[selectedCommandIndex].action();
          setShowCommandPalette(false);
        }
      }
    };
    window.addEventListener("keydown", handlePaletteKeys);
    return () => window.removeEventListener("keydown", handlePaletteKeys);
  }, [showCommandPalette, selectedCommandIndex, filteredCommands]);

  return (
    <div className="min-h-screen bg-[#000000] text-[#FFFFFF] flex flex-col font-sans selection:bg-purple-500/30 selection:text-purple-200">
      {/* Top Header Bar with Desktop Menus */}
      <header className="h-12 border-b border-[#1E1E1E] bg-[#0A0A0B] flex items-center justify-between px-4 sticky top-0 z-50 select-none">
        <div className="flex items-center space-x-6">
          {/* Logo and Name */}
          <div className="flex items-center space-x-2.5">
            <div className="h-7 w-7 rounded bg-gradient-to-tr from-purple-600 to-blue-500 flex items-center justify-center shadow-lg shadow-purple-500/10">
              <Layers className="h-4 w-4 text-white" />
            </div>
            <span className="text-sm font-bold bg-gradient-to-r from-white to-slate-300 bg-clip-text text-transparent">
              SlideCraft
            </span>
          </div>

          {/* Menus List */}
          <div className="flex items-center space-x-1">
            {/* File Menu */}
            <div className="relative menu-dropdown-container">
              <button
                onClick={() => setActiveDropdown(activeDropdown === "file" ? null : "file")}
                className={`px-3 py-1 rounded text-xs transition duration-150 ${
                  activeDropdown === "file" ? "bg-[#1E1E24] text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                File
              </button>
              {activeDropdown === "file" && (
                <div className="absolute left-0 mt-1.5 w-48 bg-[#121215] border border-[#23232A] rounded-lg shadow-2xl py-1 z-50 font-sans text-xs animate-fade-in">
                  <button
                    onClick={() => {
                      if (confirm("Create new presentation? This will clear current work.")) {
                        setMarkdown("# New Presentation\n- Bullet point 1\n");
                      }
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150"
                  >
                    New Presentation
                  </button>
                  <button
                    onClick={() => {
                      handleDownload();
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between"
                  >
                    <span>Download PPTX</span>
                    <span className="text-slate-500 font-mono text-[9px]">Ctrl+Enter</span>
                  </button>
                  <div className="border-t border-[#1F1F24] my-1"></div>
                  <button
                    onClick={() => {
                      setShowSettingsModal(true);
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150"
                  >
                    AI Engine Config...
                  </button>
                </div>
              )}
            </div>

            {/* Edit Menu */}
            <div className="relative menu-dropdown-container">
              <button
                onClick={() => setActiveDropdown(activeDropdown === "edit" ? null : "edit")}
                className={`px-3 py-1 rounded text-xs transition duration-150 ${
                  activeDropdown === "edit" ? "bg-[#1E1E24] text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                Edit
              </button>
              {activeDropdown === "edit" && (
                <div className="absolute left-0 mt-1.5 w-48 bg-[#121215] border border-[#23232A] rounded-lg shadow-2xl py-1 z-50 font-sans text-xs animate-fade-in">
                  <button
                    onClick={() => {
                      handleUndo();
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between"
                  >
                    <span>Undo</span>
                    <span className="text-slate-500 font-mono text-[9px]">Ctrl+Z</span>
                  </button>
                  <button
                    onClick={() => {
                      handleRedo();
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between"
                  >
                    <span>Redo</span>
                    <span className="text-slate-500 font-mono text-[9px]">Ctrl+Y</span>
                  </button>
                  <div className="border-t border-[#1F1F24] my-1"></div>
                  <button
                    onClick={() => {
                      insertFormatting("**", "**");
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between"
                  >
                    <span>Format Bold</span>
                    <span className="text-slate-500 font-mono text-[9px]">Ctrl+B</span>
                  </button>
                  <button
                    onClick={() => {
                      insertFormatting("*", "*");
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150"
                  >
                    Format Italic
                  </button>
                </div>
              )}
            </div>

            {/* Insert Menu */}
            <div className="relative menu-dropdown-container">
              <button
                onClick={() => setActiveDropdown(activeDropdown === "insert" ? null : "insert")}
                className={`px-3 py-1 rounded text-xs transition duration-150 ${
                  activeDropdown === "insert" ? "bg-[#1E1E24] text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                Insert
              </button>
              {activeDropdown === "insert" && (
                <div className="absolute left-0 mt-1.5 w-48 bg-[#121215] border border-[#23232A] rounded-lg shadow-2xl py-1 z-50 font-sans text-xs animate-fade-in">
                  <button
                    onClick={() => {
                      insertTemplate("slide");
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between"
                  >
                    <span>Standard Slide</span>
                    <span className="text-slate-500 font-mono text-[9px]">Ctrl+Shift+S</span>
                  </button>
                  <button
                    onClick={() => {
                      insertTemplate("split");
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between"
                  >
                    <span>Split Slide</span>
                    <span className="text-slate-500 font-mono text-[9px]">Ctrl+Shift+D</span>
                  </button>
                  <button
                    onClick={() => {
                      insertColumnSwitcher();
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150"
                  >
                    Right Column Break
                  </button>
                  <div className="border-t border-[#1F1F24] my-1"></div>
                  <button
                    onClick={() => {
                      setShowMediaModal("image");
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between"
                  >
                    <span>Image File...</span>
                    <span className="text-slate-500 font-mono text-[9px]">Ctrl+I</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowMediaModal("video");
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150"
                  >
                    Video File...
                  </button>
                  <button
                    onClick={() => {
                      insertLink();
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150"
                  >
                    Link...
                  </button>
                  <button
                    onClick={() => {
                      insertCodeBlock();
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150"
                  >
                    Code Block
                  </button>
                </div>
              )}
            </div>

            {/* View Menu */}
            <div className="relative menu-dropdown-container">
              <button
                onClick={() => setActiveDropdown(activeDropdown === "view" ? null : "view")}
                className={`px-3 py-1 rounded text-xs transition duration-150 ${
                  activeDropdown === "view" ? "bg-[#1E1E24] text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                View
              </button>
              {activeDropdown === "view" && (
                <div className="absolute left-0 mt-1.5 w-48 bg-[#121215] border border-[#23232A] rounded-lg shadow-2xl py-1 z-50 font-sans text-xs animate-fade-in">
                  <button
                    onClick={() => {
                      setShowSidebar(!showSidebar);
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between items-center"
                  >
                    <span>Show Left Sidebar</span>
                    <span className="font-mono text-purple-400 text-[10px]">{showSidebar ? "✓" : ""}</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowPreview(!showPreview);
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between items-center"
                  >
                    <span>Show Live Preview</span>
                    <span className="font-mono text-purple-400 text-[10px]">{showPreview ? "✓" : ""}</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowAiPanel(!showAiPanel);
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between items-center"
                  >
                    <span>Show AI Panel</span>
                    <span className="font-mono text-purple-400 text-[10px]">{showAiPanel ? "✓" : ""}</span>
                  </button>
                  <div className="border-t border-[#1F1F24] my-1"></div>
                  <button
                    onClick={() => {
                      setShowCommandPalette(true);
                      setActiveDropdown(null);
                      setCommandSearch("");
                      setSelectedCommandIndex(0);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150 flex justify-between"
                  >
                    <span>Command Palette...</span>
                    <span className="text-slate-500 font-mono text-[9px]">Ctrl+P</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowHelpModal(true);
                      setActiveDropdown(null);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-150"
                  >
                    Syntax Guide...
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right side options: Filename input and download button */}
        <div className="flex items-center space-x-3.5">
          <button
            id="ai-panel-toggle"
            onClick={() => setShowAiPanel(prev => !prev)}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded transition duration-150 border text-xs font-semibold ${
              showAiPanel
                ? "bg-purple-600/20 border-purple-500 text-purple-300 font-bold"
                : "bg-[#1E1E22] hover:bg-[#1E1E28] border-[#2E2E35] text-slate-400 hover:text-white"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-purple-400" />
            <span>AI Assistant</span>
          </button>

          {/* Filename input */}
          <div className="relative flex items-center">
            <FileText className="absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="presentation.pptx"
              className="bg-[#121214] border border-[#2E2E35] rounded pl-8 pr-3 py-1 text-xs w-44 text-slate-200 focus:outline-none focus:border-purple-500 transition duration-150 font-mono"
            />
          </div>

          <button
            onClick={() => setShowSettingsModal(true)}
            className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#1E1E22] transition duration-150 border border-transparent"
            title="Configure AI Keys & Models"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            id="download-btn"
            onClick={handleDownload}
            className="flex items-center space-x-1.5 bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white px-3.5 py-1 rounded text-xs font-semibold transition duration-150 shadow-md shadow-purple-500/10 active:scale-[0.98]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download PPTX</span>
          </button>
        </div>
      </header>

      {/* Main Workspace split screen */}
      <main className="flex-1 flex overflow-hidden">
        {/* Left Sidebar: File Tree & Outline */}
        {showSidebar && (
          <section className={`w-full md:w-60 border-r border-[#1E1E1E] bg-[#0A0A0B] flex-col flex-shrink-0 select-none ${
            activeMobileTab === "outline" ? "flex" : "hidden md:flex"
          }`}>
            {/* File Tree Section */}
            <div className="p-4 border-b border-[#141416]">
              <h3 className="text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-3">File Tree</h3>
              <div className="space-y-2">
                <div className="flex items-center space-x-2 text-xs text-slate-300 bg-[#15151A] px-2 py-1.5 rounded border border-[#2E2E38]">
                  <FileText className="h-3.5 w-3.5 text-purple-400" />
                  <span className="font-mono truncate">{fileName.replace(/\.pptx$/, "") || "presentation"}.md</span>
                </div>
              </div>
            </div>

            {/* File Outline Section */}
            <div className="flex-1 flex flex-col overflow-hidden p-4">
              <h3 className="text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-3 flex items-center justify-between">
                <span>File Outline</span>
                <span className="bg-[#1C1C24] text-[9px] text-slate-400 px-1.5 py-0.5 rounded font-mono font-normal">
                  {slides.length} slides
                </span>
              </h3>
              <div className="flex-1 overflow-y-auto space-y-1 pr-1 scrollbar-thin">
                {slides.map((slide, idx) => {
                  const isSelected = idx === activePreviewIndex;
                  return (
                    <button
                      key={idx}
                      onClick={() => {
                        setActivePreviewIndex(idx);
                        // Scroll Monaco to this slide
                        const lineIndices = getSlideLineNumbers(markdown);
                        const lineNum = lineIndices[idx] || 1;
                        if (editorRef.current) {
                          editorRef.current.focus();
                          editorRef.current.revealLineInCenter(lineNum);
                          editorRef.current.setPosition({ lineNumber: lineNum, column: 1 });
                        }
                        // Scroll preview card into view
                        const cardElement = document.getElementById(`slide-card-${idx}`);
                        if (cardElement) {
                          cardElement.scrollIntoView({ behavior: "smooth", block: "center" });
                        }
                      }}
                      className={`w-full text-left flex items-start space-x-2 px-2 py-1.5 rounded text-xs transition duration-150 border ${
                        isSelected
                          ? "bg-[#1E1E2D] border-[#3E3E52] text-purple-200 font-semibold"
                          : "bg-transparent border-transparent text-slate-400 hover:bg-[#14141A] hover:text-white"
                      }`}
                    >
                      {slide.layout === "split" ? (
                        <Columns className="h-3.5 w-3.5 text-blue-400 flex-shrink-0 mt-0.5" />
                      ) : (
                        <Layout className="h-3.5 w-3.5 text-purple-400 flex-shrink-0 mt-0.5" />
                      )}
                      <span className="truncate">{slide.title || `Slide ${idx + 1}`}</span>
                    </button>
                  );
                })}
                {slides.length === 0 && (
                  <div className="text-[10px] text-slate-600 italic px-2">No slides found in document</div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Left Panel: Code-like Editor */}
        <section className={`flex-1 flex-col border-r border-[#1E1E1E] bg-[#050505] overflow-y-auto ${
          activeMobileTab === "editor" ? "flex" : "hidden md:flex"
        }`}>
          {/* SlideCraft Presentation Toolbar */}
          <div className="min-h-10 h-auto border-b border-[#1A1A1A] bg-[#0C0C0E] px-4 flex items-center justify-between text-xs select-none flex-shrink-0 overflow-visible py-1">
            <div className="flex flex-wrap items-center gap-2 py-1 overflow-visible">
              {/* Collapse Sidebars Controls */}
              <div className="flex items-center space-x-1 pr-2 border-r border-[#1E1E24] flex-shrink-0">
                <button
                  onClick={() => setShowSidebar(!showSidebar)}
                  className={`p-1.5 rounded transition duration-150 ${
                    showSidebar
                      ? "bg-[#1E1E22] text-purple-400 hover:text-white"
                      : "text-slate-500 hover:text-slate-300"
                  }`}
                  title="Toggle Left Sidebar (File Outline)"
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setShowPreview(!showPreview)}
                  className={`p-1.5 rounded transition duration-150 ${
                    showPreview
                      ? "bg-[#1E1E22] text-blue-400 hover:text-white"
                      : "text-slate-500 hover:text-slate-300"
                  }`}
                  title="Toggle Right Panel (Live Preview)"
                >
                  <PanelRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Undo / Redo */}
              <div className="flex items-center space-x-1">
                <button
                  onClick={handleUndo}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150"
                  title="Undo (Ctrl+Z)"
                >
                  <Undo className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={handleRedo}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150"
                  title="Redo (Ctrl+Y)"
                >
                  <Redo className="h-3.5 w-3.5" />
                </button>
              </div>

              <span className="text-slate-800">|</span>

              {/* Bold / Italic */}
              <div className="flex items-center space-x-1 font-sans">
                <button
                  onClick={() => insertFormatting("**", "**")}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150 font-bold"
                  title="Bold Text (Ctrl+B)"
                >
                  <Bold className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => insertFormatting("*", "*")}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150 italic"
                  title="Italic Text"
                >
                  <Italic className="h-3.5 w-3.5" />
                </button>
              </div>

              <span className="text-slate-800">|</span>

              {/* Font & Color Selectors */}
              <div className="flex items-center space-x-2 relative menu-dropdown-container">
                {/* Font Selector Button */}
                <div className="relative">
                  <button
                    onClick={() => {
                      setShowFontDropdown(!showFontDropdown);
                      setShowColorDropdown(false);
                      setShowAnimationDropdown(false);
                    }}
                    className="flex items-center space-x-1 px-2 py-1 rounded bg-[#1E1E22] hover:bg-[#25252B] text-slate-400 hover:text-white transition duration-150 text-[10px]"
                    title="Change Font Family"
                  >
                    <span className="font-semibold uppercase tracking-wider text-[8px] text-slate-500">Font</span>
                  </button>
                  {showFontDropdown && (
                    <div className="absolute left-0 mt-1 w-32 bg-[#121215] border border-[#23232A] rounded shadow-2xl py-1 z-50 font-sans text-xs">
                      {FONTS.map((f) => (
                        <button
                          key={f}
                          onClick={() => applyFont(f)}
                          className="w-full text-left px-2.5 py-1.5 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-100 font-mono text-[10px]"
                          style={{ fontFamily: f }}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Color Selector Button */}
                <div className="relative">
                  <button
                    onClick={() => {
                      setShowColorDropdown(!showColorDropdown);
                      setShowFontDropdown(false);
                      setShowAnimationDropdown(false);
                    }}
                    className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150 flex items-center space-x-1"
                    title="Change Text Color"
                  >
                    <div className="h-3.5 w-3.5 rounded-full border border-slate-700 bg-gradient-to-tr from-red-500 via-green-500 to-blue-500" />
                  </button>
                  {showColorDropdown && (
                    <div className="absolute right-0 mt-1 w-36 bg-[#121215] border border-[#23232A] rounded shadow-2xl p-2 z-50 font-sans text-xs">
                      <div className="grid grid-cols-4 gap-1.5 mb-2">
                        {PRESET_COLORS.map((c) => (
                          <button
                            key={c.name}
                            onClick={() => applyColor(c.hex)}
                            className="h-5 w-5 rounded border border-[#23232A] hover:border-slate-400 transition"
                            style={{ backgroundColor: c.hex }}
                            title={c.name}
                          />
                        ))}
                      </div>
                      <div className="border-t border-[#1F1F24] pt-1.5 flex items-center justify-between">
                        <span className="text-[9px] text-slate-500">Custom:</span>
                        <input
                          type="color"
                          onChange={(e) => applyColor(e.target.value)}
                          className="h-5 w-8 bg-transparent border-0 cursor-pointer p-0"
                          title="Custom Color Picker"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Animation Selector Button */}
                <div className="relative">
                  <button
                    onClick={() => {
                      setShowAnimationDropdown(!showAnimationDropdown);
                      setShowFontDropdown(false);
                      setShowColorDropdown(false);
                    }}
                    className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150 flex items-center space-x-1"
                    title="Add Entrance Animation"
                  >
                    <Zap className="h-3.5 w-3.5 text-yellow-400" />
                  </button>
                  {showAnimationDropdown && (
                    <div className="absolute right-0 mt-1 w-32 bg-[#121215] border border-[#23232A] rounded shadow-2xl py-1 z-50 font-sans text-xs">
                      {["fade", "zoom", "fly"].map((type) => (
                        <button
                          key={type}
                          onClick={() => applyAnimation(type)}
                          className="w-full text-left px-2.5 py-1.5 hover:bg-[#1E1E2A] text-slate-300 hover:text-white transition duration-100 font-mono text-[10px] capitalize"
                        >
                          {type} In
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <span className="text-slate-800">|</span>

              {/* Headers & List */}
              <div className="flex items-center space-x-1">
                <button
                  onClick={() => insertFormatting("# ", "")}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150"
                  title="Slide Title (#)"
                >
                  <Heading1 className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => insertFormatting("## ", "")}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150"
                  title="Section Header (##)"
                >
                  <Heading2 className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => insertFormatting("- ", "")}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150"
                  title="Bullet List Item (-)"
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>

              <span className="text-slate-800">|</span>

              {/* Slide Layouts (SlideCraft Specific) */}
              <div className="flex items-center space-x-1.5">
                <button
                  onClick={() => insertTemplate("slide")}
                  className="flex items-center space-x-1 px-2 py-1 rounded bg-[#1E1E22] hover:bg-[#25252B] text-slate-300 hover:text-white border border-[#2E2E35] transition duration-150 text-[10px]"
                  title="Insert Standard Slide Block (Ctrl+Shift+S)"
                >
                  <Layout className="h-3 w-3 text-purple-400" />
                  <span>Standard Slide</span>
                </button>
                <button
                  onClick={() => insertTemplate("split")}
                  className="flex items-center space-x-1 px-2 py-1 rounded bg-[#1E1E22] hover:bg-[#25252B] text-slate-300 hover:text-white border border-[#2E2E35] transition duration-150 text-[10px]"
                  title="Insert Double Columns Slide Block (Ctrl+Shift+D)"
                >
                  <Columns className="h-3 w-3 text-blue-400" />
                  <span>Split Slide</span>
                </button>
                <button
                  onClick={insertColumnSwitcher}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150"
                  title="Insert Right Column Container (::: right)"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 text-amber-400" />
                </button>
              </div>

              <span className="text-slate-800">|</span>

              {/* Insert Objects */}
              <div className="flex items-center space-x-1">
                <button
                  onClick={() => setShowMediaModal("image")}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-emerald-400 hover:text-emerald-300 transition duration-150"
                  title="Insert Image (Ctrl+I)"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                </button>
                <input
                  type="file"
                  id="hidden-image-input"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                />
                <button
                  onClick={() => setShowMediaModal("video")}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-rose-400 hover:text-rose-350 transition duration-150"
                  title="Insert Video"
                >
                  <Video className="h-3.5 w-3.5" />
                </button>
                <input
                  type="file"
                  id="hidden-video-input"
                  accept="video/*"
                  onChange={handleVideoUpload}
                  className="hidden"
                />
                <button
                  onClick={insertLink}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150"
                  title="Insert Link Markdown"
                >
                  <Link className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={insertCodeBlock}
                  className="p-1.5 rounded hover:bg-[#1E1E22] text-slate-400 hover:text-white transition duration-150"
                  title="Insert Code Block (```)"
                >
                  <Code className="h-3.5 w-3.5" />
                </button>
              </div>

            </div>

            {/* Right side: characters counter */}
            <div className="flex items-center space-x-3 text-slate-500 font-mono text-[10px] flex-shrink-0 pr-2">
              <span>{markdown.split('\n').length} lines</span>
              <span>•</span>
              <span>{markdown.length} characters</span>
            </div>
          </div>



          {/* Image Manager panel */}
          {Object.keys(images).length > 0 && (
            <div className="border-b border-[#1E1E1E] bg-[#080808] p-3 flex items-center space-x-3 overflow-x-auto text-[11px] flex-shrink-0 select-none">
              <span className="text-slate-500 font-mono flex-shrink-0">Images ({Object.keys(images).length}):</span>
              <div className="flex items-center space-x-2.5">
                {Object.entries(images).map(([id, base64Url]) => (
                  <div key={id} className="relative group flex-shrink-0 h-10 w-16 bg-[#121212] border border-[#222222] rounded overflow-hidden cursor-pointer hover:border-purple-500 transition duration-150">
                    <img
                      src={base64Url}
                      alt="Thumbnail"
                      className="h-full w-full object-cover"
                      onClick={() => {
                        const altText = prompt("Enter a description/name for this image tag:", "Pasted Image") || "Pasted Image";
                        const tag = `\n![${altText}](${id})\n`;
                        if (editorRef.current && monacoRef.current) {
                          const editor = editorRef.current;
                          const selection = editor.getSelection();
                          const range = new monacoRef.current.Range(
                            selection.startLineNumber,
                            selection.startColumn,
                            selection.endLineNumber,
                            selection.endColumn
                          );
                          const textEdit = { identifier: { major: 1, minor: 1 }, range: range, text: tag, forceMoveMarkers: true };
                          editor.executeEdits("thumbnail-source", [textEdit]);
                          editor.focus();
                        } else {
                          setMarkdown((prev) => prev + tag);
                        }
                      }}
                      title="Click to insert image in editor"
                    />
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm("Delete this image from memory?")) {
                          setImages(prev => {
                            const copy = { ...prev };
                            delete copy[id];
                            return copy;
                          });
                        }
                      }}
                      className="absolute top-0 right-0 bg-red-600/90 text-white p-0.5 rounded-bl opacity-0 group-hover:opacity-100 transition duration-150"
                      title="Delete Image"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Custom Editor Area */}
          <div className="flex-1 relative bg-[#1e1e1e]">
            <Editor
              height="100%"
              defaultLanguage="markdown"
              theme="vs-dark"
              value={markdown}
              onChange={(value) => setMarkdown(value || "")}
              onMount={handleEditorDidMount}
              options={{
                minimap: { enabled: false },
                fontSize: 14,
                lineHeight: 24,
                fontFamily: "Fira Code, Menlo, Monaco, Consolas, Courier New, monospace",
                wordWrap: "on",
                lineNumbers: "on",
                scrollbar: {
                  vertical: "auto",
                  horizontal: "auto"
                },
                suggestOnTriggerCharacters: true,
                quickSuggestions: {
                  other: true,
                  comments: true,
                  strings: true
                },
                padding: { top: 16, bottom: 16 },
                tabSize: 2,
              }}
            />
          </div>
        </section>

        {(showPreview || showAiPanel) && (
          <section className={`w-full md:w-1/2 flex flex-col bg-[#080808] overflow-y-auto ${
            activeMobileTab === "preview" ? "flex" : "hidden md:flex"
          }`}>
            {showAiPanel ? (
              <div className="flex-1 flex flex-col h-full bg-[#08080A] overflow-y-auto">
                {/* AI Panel Header */}
                <div className="h-12 border-b border-[#1E1E1E] bg-[#0E0E10] px-4 flex items-center justify-between text-xs text-slate-400 sticky top-0 z-10 flex-shrink-0 select-none">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="h-4 w-4 text-purple-400" />
                    <span className="font-bold text-slate-200">AI Presentation Assistant</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => setShowSettingsModal(true)}
                      className="px-2.5 py-1 rounded bg-[#1E1E22] hover:bg-[#2A2A32] text-purple-400 hover:text-purple-300 border border-[#2E2E35] text-[10px] transition duration-150 flex items-center space-x-1"
                      title="Configure API credentials and custom models"
                    >
                      <Settings className="h-3 w-3" />
                      <span>Configure API</span>
                    </button>
                    <button
                      onClick={() => setShowAiPanel(false)}
                      className="p-1 rounded bg-[#1E1E22] hover:bg-red-950/40 text-slate-400 hover:text-red-400 transition"
                      title="Close AI Assistant and Show Preview"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* AI Panel Content */}
                <div className="flex-1 p-6 space-y-6 text-xs text-slate-300 font-sans leading-relaxed">
                  {/* Provider Choice */}
                  <div className="space-y-2">
                    <label className="text-slate-400 block font-semibold text-xs uppercase tracking-wider">AI Service Provider</label>
                    <div className="flex space-x-2">
                      <button
                        onClick={() => {
                          setAiProvider("gemini");
                          setAiError(null);
                        }}
                        className={`flex-1 py-2 rounded font-medium border text-center transition duration-150 ${
                          aiProvider === "gemini"
                            ? "bg-purple-650/20 border-purple-500 text-purple-300 font-bold"
                            : "bg-[#141416] border-transparent text-slate-400 hover:text-white"
                        }`}
                      >
                        Gemini AI
                      </button>
                      <button
                        onClick={() => {
                          setAiProvider("groq");
                          setAiError(null);
                        }}
                        className={`flex-1 py-2 rounded font-medium border text-center transition duration-150 ${
                          aiProvider === "groq"
                            ? "bg-blue-600/20 border-blue-500 text-blue-300 font-bold"
                            : "bg-[#141416] border-transparent text-slate-400 hover:text-white"
                        }`}
                      >
                        Groq Cloud
                      </button>
                    </div>
                  </div>

                  {/* Model Selection */}
                  <div className="space-y-2 bg-[#0E0E11] p-3 rounded border border-[#1A1A1F]">
                    <div className="flex justify-between items-center text-[10px] text-slate-500">
                      <span>Active Model: <strong className="text-slate-300 font-mono">{aiProvider === "gemini" ? geminiModel : groqModel}</strong></span>
                      {(() => {
                        const key = aiProvider === "gemini" ? geminiApiKey : groqApiKey;
                        if (!key) return <span className="text-red-400 font-bold">⚠️ Key missing</span>;
                        return <span className="text-emerald-500 font-medium">Ready</span>;
                      })()}
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto mt-2 pr-1 scrollbar-thin">
                      {(() => {
                        const fetchedList = aiProvider === "gemini" ? geminiModels : groqModels;
                        const knownList = aiProvider === "gemini" ? KNOWN_GEMINI_MODELS : KNOWN_GROQ_MODELS;
                        const activeModel = aiProvider === "gemini" ? geminiModel : groqModel;
                        const setActive = aiProvider === "gemini" ? setGeminiModel : setGroqModel;
                        const displayed = Array.from(new Set([...fetchedList, ...knownList]));
                        return displayed.map((m) => {
                          const isSelected = activeModel === m;
                          return (
                            <button
                              key={m}
                              onClick={() => setActive(m)}
                              className={`px-2.5 py-1 rounded text-[10px] font-mono transition duration-150 ${
                                isSelected
                                  ? "bg-purple-600/30 text-purple-300 border border-purple-500/50 font-bold"
                                  : "bg-[#16161C] hover:bg-[#202028] text-slate-400 border border-transparent"
                              }`}
                            >
                              {m}
                            </button>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  {/* Presentation Topic & Instructions */}
                  <div className="space-y-2">
                    <label className="text-slate-400 block font-semibold text-xs uppercase tracking-wider">Presentation Topic & Instructions</label>
                    <textarea
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="Describe your presentation... E.g., An introduction to Machine Learning, 4 slides, showing split comparison of Supervised vs Unsupervised learning."
                      className="w-full h-24 bg-[#121215] border border-[#232328] rounded-lg p-3 text-slate-200 focus:outline-none focus:border-purple-500 resize-none font-sans text-xs leading-normal focus:ring-1 focus:ring-purple-500"
                    />
                  </div>

                  {/* Attached Documents Context (RAG reference files) */}
                  <div className="space-y-2 pt-2 border-t border-[#1C1C1E]">
                    <div className="flex items-center justify-between">
                      <label className="text-slate-400 block font-semibold text-xs uppercase tracking-wider flex items-center space-x-1.5">
                        <Paperclip className="h-3.5 w-3.5 text-purple-400" />
                        <span>Reference Context (PDF, DOCX, PPTX, TXT)</span>
                      </label>
                      <button
                        onClick={() => docInputRef.current?.click()}
                        disabled={isParsingFile || isGenerating}
                        className="text-[10px] font-semibold text-purple-400 hover:text-purple-300 flex items-center space-x-1 transition duration-150 active:scale-95 disabled:opacity-50"
                      >
                        <Upload className="h-3 w-3" />
                        <span>{isParsingFile ? "Extracting..." : "Attach File"}</span>
                      </button>
                      <input
                        ref={docInputRef}
                        type="file"
                        accept=".pdf,.docx,.pptx,.txt,.md,.json"
                        multiple
                        onChange={handleDocumentUpload}
                        className="hidden"
                      />
                    </div>
                    {attachedFiles.length > 0 ? (
                      <div className="space-y-1.5 max-h-32 overflow-y-auto bg-[#0A0A0C] border border-[#1E1E22] rounded p-2.5 text-[10px]">
                        {attachedFiles.map((file) => (
                          <div key={file.id} className="flex items-center justify-between text-slate-350 bg-[#121215] px-2 py-1.5 rounded border border-[#232328]">
                            <span className="truncate max-w-[80%] font-mono" title={file.name}>
                              {file.name} ({(file.size / 1024).toFixed(1)} KB)
                            </span>
                            <button
                              onClick={() => removeAttachedFile(file.id)}
                              className="text-red-500 hover:text-red-400 p-0.5"
                              title="Remove file reference"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-500 italic bg-[#0A0A0C] border border-[#1C1C1E] border-dashed rounded p-3 text-center">
                        No files attached. AI will generate content from general knowledge. Attach books or files to use them as reference source.
                      </div>
                    )}
                  </div>

                  {/* AI Image Generator */}
                  <div className="space-y-2 pt-2 border-t border-[#1C1C1E]">
                    <label className="text-slate-400 block font-semibold text-xs uppercase tracking-wider flex items-center space-x-1.5">
                      <ImageIcon className="h-3.5 w-3.5 text-purple-400" />
                      <span>AI Image Generator (Pollinations.ai / Cloudflare)</span>
                    </label>
                    <div className="flex space-x-2">
                      <input
                        type="text"
                        value={aiImagePrompt}
                        onChange={(e) => setAiImagePrompt(e.target.value)}
                        placeholder="E.g., A clean modern slide background showing brain cells, digital art"
                        className="flex-1 bg-[#121215] border border-[#232328] rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-purple-500 text-xs font-sans focus:ring-1 focus:ring-purple-500"
                        disabled={isGeneratingImage}
                      />
                      <button
                        onClick={handleGenerateAiImage}
                        disabled={isGeneratingImage || !aiImagePrompt.trim()}
                        className="px-4 py-2 bg-[#1C152A] hover:bg-[#2A203F] disabled:opacity-50 text-purple-300 font-semibold rounded-lg border border-purple-800/60 hover:border-purple-600 transition text-xs flex-shrink-0"
                      >
                        {isGeneratingImage ? "Generating..." : "Generate"}
                      </button>
                    </div>
                  </div>

                  {/* Error messages */}
                  {aiError && (
                    <div className="bg-red-500/10 border border-red-500/30 text-red-400 p-3 rounded-lg text-[11px] leading-relaxed flex items-start space-x-2 font-mono">
                      <span className="font-bold flex-shrink-0">Error:</span>
                      <span>{aiError}</span>
                    </div>
                  )}

                  {/* Action buttons */}
                  <div className="flex flex-col space-y-2.5 pt-4 border-t border-[#1C1C1E]">
                    <div className="text-[10px] text-slate-500 h-4">
                      {isGenerating && (
                        <span className="flex items-center space-x-2">
                          <span className="h-1.5 w-1.5 rounded-full bg-purple-500 animate-ping" />
                          <span className="animate-pulse">Building slides via {aiProvider}...</span>
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={handleAiGenerateInfographic}
                        disabled={isGenerating}
                        className="px-3 py-2 bg-[#15151F] hover:bg-[#1C1C2B] disabled:opacity-50 text-purple-300 font-medium rounded-lg border border-purple-900/60 hover:border-purple-700/80 transition text-xs text-center"
                        title="Generate a Mermaid diagram infographic at the current cursor"
                      >
                        Infographic
                      </button>
                      <button
                        onClick={() => handleAiGenerate("append")}
                        disabled={isGenerating}
                        className="px-3 py-2 bg-[#1E1E1E] hover:bg-slate-800 disabled:opacity-50 text-slate-355 font-medium rounded-lg border border-slate-700 transition text-xs text-center"
                      >
                        Append
                      </button>
                      <button
                        onClick={() => handleAiGenerate("replace")}
                        disabled={isGenerating}
                        className="px-3 py-2 bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 disabled:opacity-50 text-white font-semibold rounded-lg transition shadow-lg shadow-purple-500/10 hover:shadow-purple-500/20 active:scale-[0.98] text-xs text-center"
                      >
                        {isGenerating ? "Working..." : "Replace"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Preview Tool Bar */}
                <div className="h-12 border-b border-[#1E1E1E] bg-[#0E0E0E] px-4 flex items-center justify-between text-xs text-slate-400 sticky top-0 z-10 flex-shrink-0 select-none">
                  <div className="flex items-center space-x-1.5">
                    <span className="text-slate-500 font-mono text-[9px] uppercase tracking-wider">Canvas Theme:</span>
                    <button
                      onClick={() => setSlideTheme("light")}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition ${
                        slideTheme === "light"
                          ? "bg-white text-black border-white"
                          : "bg-[#1E1E22] text-slate-400 border-transparent hover:text-white"
                      }`}
                    >
                      Light
                    </button>
                    <button
                      onClick={() => setSlideTheme("dark")}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition ${
                        slideTheme === "dark"
                          ? "bg-[#161618] text-white border-purple-500/70"
                          : "bg-[#1E1E22] text-slate-400 border-transparent hover:text-white"
                      }`}
                    >
                      Dark
                    </button>
                  </div>

                  <div className="flex items-center space-x-3">
                    {/* Stepper */}
                    <div className="flex items-center space-x-1">
                      <button
                        onClick={() => {
                          const nextIdx = Math.max(0, activePreviewIndex - 1);
                          setActivePreviewIndex(nextIdx);
                          const element = document.getElementById(`slide-card-${nextIdx}`);
                          if (element) element.scrollIntoView({ behavior: "smooth", block: "center" });
                        }}
                        disabled={activePreviewIndex === 0}
                        className="p-1 rounded bg-[#1E1E22] hover:bg-[#2A2A32] text-slate-400 hover:text-white disabled:opacity-30 disabled:hover:text-slate-400 transition"
                        title="Previous Slide"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span className="text-slate-400 font-mono text-[10px] min-w-[70px] text-center">
                        {slides.length > 0 ? activePreviewIndex + 1 : 0} of {slides.length}
                      </span>
                      <button
                        onClick={() => {
                          const nextIdx = Math.min(slides.length - 1, activePreviewIndex + 1);
                          setActivePreviewIndex(nextIdx);
                          const element = document.getElementById(`slide-card-${nextIdx}`);
                          if (element) element.scrollIntoView({ behavior: "smooth", block: "center" });
                        }}
                        disabled={activePreviewIndex === slides.length - 1}
                        className="p-1 rounded bg-[#1E1E22] hover:bg-[#2A2A32] text-slate-400 hover:text-white disabled:opacity-30 disabled:hover:text-slate-400 transition"
                        title="Next Slide"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <span className="text-slate-700">|</span>

                    <button
                      onClick={() => {
                        const element = document.getElementById(`slide-card-${activePreviewIndex}`);
                        if (element) {
                          element.scrollIntoView({ behavior: "smooth", block: "center" });
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-[#1E1E22] hover:bg-[#2A2A32] text-slate-300 hover:text-white border border-[#2E2E35] text-[10px] transition duration-150"
                      title="Locate selected slide in preview pane"
                    >
                      Locate
                    </button>
                  </div>
                </div>

                {/* Slide Cards Container */}
                <div className="flex-1 p-8 space-y-12 flex flex-col items-center">
                  {slides.map((slide, index) => {
                    const isActive = index === activePreviewIndex;

                    return (
                      <div
                        key={index}
                        id={`slide-card-${index}`}
                        onClick={() => setActivePreviewIndex(index)}
                        className={`w-full max-w-[620px] transition-all duration-300 relative group cursor-pointer ${
                          isActive
                            ? "ring-2 ring-purple-600 ring-offset-4 ring-offset-[#000000]"
                            : "opacity-75 hover:opacity-100 hover:scale-[1.01]"
                        }`}
                      >
                        {/* Slide number badge */}
                        <div className="absolute -top-3 -left-3 h-7 w-7 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center text-xs font-bold text-slate-300 shadow-md group-hover:border-purple-500 group-hover:text-purple-400 transition-colors duration-200">
                          {index + 1}
                        </div>

                        {/* Layout indicator badge */}
                        <div className="absolute -top-3 right-4 bg-slate-950/80 backdrop-blur-sm border border-slate-800 text-[10px] font-mono px-2 py-0.5 rounded text-slate-400 flex items-center space-x-1">
                          {slide.layout === "split" ? (
                            <>
                              <Columns className="h-3 w-3 text-purple-400" />
                              <span>Split Layout</span>
                            </>
                          ) : (
                            <>
                              <Layout className="h-3 w-3 text-blue-400" />
                              <span>Standard Layout</span>
                            </>
                          )}
                        </div>

                        {/* Slide Card Body */}
                        <div className={`w-full aspect-[16/9] rounded-lg shadow-2xl overflow-hidden p-8 flex flex-col justify-between font-sans select-none border transition-colors duration-200 ${
                          slideTheme === "dark"
                            ? "bg-[#09090A] border-slate-800 text-slate-200"
                            : "bg-white border-slate-200 text-slate-800"
                        }`}>
                          {/* Header */}
                          <div className={`border-b pb-3 ${
                            slideTheme === "dark" ? "border-slate-800" : "border-slate-100"
                          }`}>
                            <h2 className={`text-2xl font-extrabold leading-tight ${
                              slideTheme === "dark" ? "text-slate-50 animate-fade-in" : "text-slate-950"
                            }`}>
                              {slide.title}
                            </h2>
                          </div>

                          {/* Content Area */}
                          <div className="flex-1 py-4 overflow-hidden">
                            {slide.layout === "split" ? (
                              <div className="grid grid-cols-2 gap-6 h-full">
                                 <div className={`flex flex-col h-full border-r pr-3 ${
                                   slideTheme === "dark" ? "border-slate-800" : "border-slate-100"
                                 }`}>
                                   <ul className="list-disc pl-4 space-y-1.5 text-xs">
                                     {slide.leftBullets.map((bullet, idx) => renderBullet(bullet, idx, true))}
                                     {slide.leftBullets.length === 0 && !slide.leftTable && (
                                       <span className="text-[10px] text-slate-500 italic">Left column content</span>
                                     )}
                                    </ul >
                                    {renderTable(slide.leftTable)}
                                 </div>
      
                                 {/* Right Column Preview */}
                                 <div className="flex flex-col h-full">
                                   <ul className="list-disc pl-4 space-y-1.5 text-xs">
                                     {slide.rightBullets.map((bullet, idx) => renderBullet(bullet, idx, true))}
                                     {slide.rightBullets.length === 0 && !slide.rightTable && (
                                       <span className="text-[10px] text-slate-500 italic">Right column content</span>
                                     )}
                                   </ul>
                                   {renderTable(slide.rightTable)}
                                 </div>
                               </div>
                            ) : (
                              <div className="h-full pr-1">
                                <ul className="list-disc pl-5 space-y-2 text-sm">
                                  {slide.leftBullets.map((bullet, idx) => renderBullet(bullet, idx, false))}
                                  {slide.leftBullets.length === 0 && !slide.leftTable && (
                                    <span className="text-[10px] text-slate-500 italic">No slide content added</span>
                                  )}
                                </ul>
                                {renderTable(slide.leftTable)}
                              </div>
                            )}
                          </div>

                          {/* Footer */}
                          <div className={`pt-2 border-t flex items-center justify-between text-[9px] text-slate-400 font-mono ${
                            slideTheme === "dark" ? "border-slate-800" : "border-slate-50"
                          }`}>
                            <span>SlideCraft Engine</span>
                            <span>Slide {index + 1} of {slides.length}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        )}
      </main>

      {/* Syntax Guide Modal */}
      {showHelpModal && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50 animate-fade-in backdrop-blur-sm">
          <div className="bg-[#121212] border border-[#222222] rounded-xl max-w-xl w-full p-6 text-slate-300 shadow-2xl relative">
            <h3 className="text-lg font-bold text-white mb-4 flex items-center space-x-2">
              <Sparkles className="h-5 w-5 text-purple-400" />
              <span>SlideCraft Syntax Guide</span>
            </h3>

            <div className="space-y-4 text-xs font-sans max-h-[70vh] overflow-y-auto pr-1">
              <div>
                <h4 className="font-bold text-emerald-400 mb-1 font-mono uppercase tracking-wider text-[10px]">
                  Keyboard Shortcuts & Helpers
                </h4>
                <div className="grid grid-cols-2 gap-2 text-slate-400 bg-[#080808] p-3 rounded-lg border border-[#1C1C1C] mb-3">
                  <div><kbd className="bg-[#1E1E1E] text-slate-200 px-1.5 py-0.5 rounded font-mono text-[10px]">Ctrl + Enter</kbd> : Export PPTX</div>
                  <div><kbd className="bg-[#1E1E1E] text-slate-200 px-1.5 py-0.5 rounded font-mono text-[10px]">Ctrl + B</kbd> : Bold Text</div>
                  <div><kbd className="bg-[#1E1E1E] text-slate-200 px-1.5 py-0.5 rounded font-mono text-[10px]">Ctrl + I</kbd> : Insert Image</div>
                  <div><kbd className="bg-[#1E1E1E] text-slate-200 px-1.5 py-0.5 rounded font-mono text-[10px]">Ctrl+Shift+S</kbd> : Standard Slide</div>
                  <div><kbd className="bg-[#1E1E1E] text-slate-200 px-1.5 py-0.5 rounded font-mono text-[10px]">Ctrl+Shift+D</kbd> : Split Slide</div>
                  <div><kbd className="bg-[#1E1E1E] text-slate-200 px-1.5 py-0.5 rounded font-mono text-[10px]">Ctrl+Shift+A</kbd> : AI Panel</div>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-purple-400 mb-1 font-mono uppercase tracking-wider text-[10px]">
                  Slide Divider
                </h4>
                <p className="mb-1 text-slate-400">
                  Separate slides by adding <code className="bg-[#1E1E1E] text-slate-200 px-1 py-0.5 rounded font-mono">---</code> on its own line:
                </p>
                <pre className="bg-[#080808] p-2 rounded border border-[#1C1C1C] font-mono text-[11px] text-slate-400">
{`# First Slide title
- Bullet list item

---
# Second Slide title`}
                </pre>
              </div>

              <div>
                <h4 className="font-bold text-purple-400 mb-1 font-mono uppercase tracking-wider text-[10px]">
                  Headers & Bullets
                </h4>
                <p className="mb-1 text-slate-400">
                  Headers starting with <code className="bg-[#1E1E1E] text-slate-200 px-1 py-0.5 rounded font-mono"># </code> map to slide titles. Bullets starting with <code className="bg-[#1E1E1E] text-slate-200 px-1 py-0.5 rounded font-mono">- </code> or <code className="bg-[#1E1E1E] text-slate-200 px-1 py-0.5 rounded font-mono">* </code> map to bullet points. Indentation controls the hierarchy:
                </p>
                <pre className="bg-[#080808] p-2 rounded border border-[#1C1C1C] font-mono text-[11px] text-slate-400">
{`# Slide Title
- Main bullet point
  - Sub-bullet level 1
    - Sub-bullet level 2`}
                </pre>
              </div>

              <div>
                <h4 className="font-bold text-purple-400 mb-1 font-mono uppercase tracking-wider text-[10px]">
                  Split columns (Multi-column Layout)
                </h4>
                <p className="mb-1 text-slate-400">
                  Add <code className="bg-[#1E1E1E] text-slate-200 px-1 py-0.5 rounded font-mono">&lt;!-- layout: split --&gt;</code> to the top of a slide block. Use <code className="bg-[#1E1E1E] text-slate-200 px-1 py-0.5 rounded font-mono">::: right</code> to shift contents to the right column, and close it with <code className="bg-[#1E1E1E] text-slate-200 px-1 py-0.5 rounded font-mono">:::</code>:
                </p>
                <pre className="bg-[#080808] p-2 rounded border border-[#1C1C1C] font-mono text-[11px] text-slate-400">
{`<!-- layout: split -->
# Split Slide Title
- Left column item 1
- Left column item 2

::: right
# Right Column Header
- Right column item 1
- Right column item 2
:::`}
                </pre>
              </div>

              <div className="bg-[#18181B] p-3 rounded-lg border border-purple-900/30 flex items-start space-x-3">
                <Info className="h-5 w-5 text-purple-400 flex-shrink-0 mt-0.5" />
                <div className="text-slate-400 text-[11px] leading-relaxed">
                  <span className="text-slate-200 font-medium">Completely Client-Side: </span>
                  All parsing and presentation construction happens in pure JavaScript within the browser/webview, ensuring private, offline-first generation that works across Windows and Android devices instantly.
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setShowHelpModal(false)}
                className="bg-purple-600 hover:bg-purple-500 text-white px-4 py-1.5 rounded-lg text-xs font-semibold transition duration-200"
              >
                Close Guide
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50 animate-fade-in backdrop-blur-sm">
          <div className="bg-[#121212] border border-[#222222] rounded-xl max-w-lg w-full p-6 text-slate-300 shadow-2xl relative">
            <h3 className="text-lg font-bold text-white mb-4 flex items-center space-x-2">
              <Settings className="h-5 w-5 text-purple-400 animate-spin-slow" />
              <span>AI Engine Configuration</span>
            </h3>

            <div className="space-y-4 text-xs font-sans">
              {/* Provider Selection Tabs */}
              <div className="space-y-1.5">
                <label className="text-slate-400 block font-semibold">AI API Provider</label>
                <div className="flex space-x-2">
                  <button
                    onClick={() => {
                      setAiProvider("gemini");
                      setAiError(null);
                    }}
                    className={`flex-1 py-2 rounded font-medium transition text-center border ${
                      aiProvider === "gemini"
                        ? "bg-purple-600/20 border-purple-500 text-purple-300 font-bold"
                        : "bg-[#1E1E1E] border-transparent text-slate-400 hover:text-white"
                    }`}
                  >
                    Google Gemini
                  </button>
                  <button
                    onClick={() => {
                      setAiProvider("groq");
                      setAiError(null);
                    }}
                    className={`flex-1 py-2 rounded font-medium transition text-center border ${
                      aiProvider === "groq"
                        ? "bg-blue-600/20 border-blue-500 text-blue-300 font-bold"
                        : "bg-[#1E1E1E] border-transparent text-slate-400 hover:text-white"
                    }`}
                  >
                    Groq Cloud
                  </button>
                </div>
              </div>

              {/* API Key Input */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-slate-400 block font-semibold">API Key</label>
                  <button
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="text-slate-500 hover:text-slate-300 flex items-center space-x-1"
                  >
                    {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{showApiKey ? "Hide" : "Show"}</span>
                  </button>
                </div>
                <input
                  type={showApiKey ? "text" : "password"}
                  value={aiProvider === "gemini" ? geminiApiKey : groqApiKey}
                  onChange={(e) => aiProvider === "gemini" ? setGeminiApiKey(e.target.value) : setGroqApiKey(e.target.value)}
                  placeholder={aiProvider === "gemini" ? "AIzaSy..." : "gsk_..."}
                  className="w-full bg-[#1A1A1A] border border-[#2E2E2E] rounded px-3 py-2 text-slate-200 focus:outline-none focus:border-purple-500 font-mono text-xs"
                />
              </div>

              {/* Model Name Input */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-slate-400 block font-semibold">Active Model Name</label>
                  {/* Model Availability Badge */}
                  {(() => {
                    const currentModel = aiProvider === "gemini" ? geminiModel : groqModel;
                    const key = aiProvider === "gemini" ? geminiApiKey : groqApiKey;
                    const fetchedList = aiProvider === "gemini" ? geminiModels : groqModels;
                    const knownList = aiProvider === "gemini" ? KNOWN_GEMINI_MODELS : KNOWN_GROQ_MODELS;

                    if (!key) return null;
                    if (fetchedList.length > 0) {
                      const cleanFetched = fetchedList.map(m => m.toLowerCase());
                      const cleanCurrent = currentModel.replace(/^models\//, "").toLowerCase();
                      if (cleanFetched.includes(cleanCurrent)) {
                        return <span className="text-[9px] text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded">Live ✅</span>;
                      } else {
                        return <span className="text-[9px] text-amber-500 font-bold bg-amber-500/10 px-1.5 py-0.5 rounded">Unlisted ⚠️</span>;
                      }
                    }
                    if (knownList.includes(currentModel)) {
                      return <span className="text-[9px] text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded font-mono">Standard ℹ️</span>;
                    }
                    return null;
                  })()}
                </div>
                <div className="flex space-x-1.5">
                  <input
                    type="text"
                    value={aiProvider === "gemini" ? geminiModel : groqModel}
                    onChange={(e) => aiProvider === "gemini" ? setGeminiModel(e.target.value) : setGroqModel(e.target.value)}
                    placeholder="Type model name..."
                    className="flex-1 bg-[#1A1A1A] border border-[#2E2E2E] rounded px-3 py-2 text-slate-200 focus:outline-none focus:border-purple-500 font-mono text-xs"
                  />
                  <button
                    onClick={syncModels}
                    disabled={isSyncingModels}
                    className="px-3 bg-purple-600 hover:bg-purple-500 disabled:bg-slate-900 text-white rounded font-medium text-xs flex items-center space-x-1 transition"
                    title="Fetch live model list from API"
                  >
                    <RefreshCw className={`h-3 w-3 ${isSyncingModels ? "animate-spin" : ""}`} />
                    <span>Sync</span>
                  </button>
                </div>
              </div>

              {/* Models List Drawer */}
              <div className="space-y-1.5">
                <div className="text-[10px] text-slate-500 font-medium">Available Models:</div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto bg-[#080808] p-2 rounded border border-[#1C1C1C] scrollbar-thin">
                  {(() => {
                    const fetchedList = aiProvider === "gemini" ? geminiModels : groqModels;
                    const knownList = aiProvider === "gemini" ? KNOWN_GEMINI_MODELS : KNOWN_GROQ_MODELS;
                    const activeModel = aiProvider === "gemini" ? geminiModel : groqModel;
                    const setActive = aiProvider === "gemini" ? setGeminiModel : setGroqModel;

                    const displayed = Array.from(new Set([...fetchedList, ...knownList]));

                    return displayed.map((m) => {
                      const isSelected = activeModel === m;
                      return (
                        <button
                          key={m}
                          onClick={() => setActive(m)}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono transition ${
                            isSelected
                              ? "bg-purple-600/30 text-purple-300 border border-purple-500/50 font-bold"
                              : "bg-[#1E1E1E] hover:bg-[#2A2A2A] text-slate-405 border border-transparent"
                          }`}
                        >
                          {m}
                        </button>
                      );
                    });
                  })()}
                </div>
              </div>

              {/* Inline Suggestions Toggle */}
              <div className="space-y-1.5 pt-3 border-t border-[#1E1E24]">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5 pr-2">
                    <label className="text-slate-400 block font-semibold text-xs">Inline AI Suggestions</label>
                    <span className="text-[10px] text-slate-500">Provide ghost text completions as you type. Accept with [Tab].</span>
                  </div>
                  <button
                    onClick={() => {
                      const val = !enableInlineSuggestions;
                      setEnableInlineSuggestions(val);
                      localStorage.setItem("slidecraft_inline_suggestions", String(val));
                    }}
                    className={`px-3 py-1.5 rounded text-xs font-semibold border transition select-none flex-shrink-0 duration-150 ${
                      enableInlineSuggestions
                        ? "bg-purple-600/20 border-purple-500 text-purple-300 font-bold"
                        : "bg-[#1E1E1E] border-transparent text-slate-400 hover:text-white"
                    }`}
                  >
                    {enableInlineSuggestions ? "Enabled" : "Disabled"}
                  </button>
                </div>
              </div>

               {/* Image Generator Engine Selection */}
              <div className="space-y-3 pt-3 border-t border-[#1E1E24]">
                <div className="space-y-1">
                  <label className="text-slate-400 block font-semibold text-xs">Image Generator Engine</label>
                  <div className="flex space-x-2">
                    <button
                      onClick={() => {
                        setImageGenProvider("pollinations");
                        localStorage.setItem("slidecraft_image_gen_provider", "pollinations");
                      }}
                      className={`flex-1 py-1.5 rounded text-center border transition text-[11px] ${
                        imageGenProvider === "pollinations"
                          ? "bg-purple-650/20 border-purple-500 text-purple-300 font-bold"
                          : "bg-[#1E1E1E] border-transparent text-slate-400 hover:text-white"
                      }`}
                    >
                      Pollinations.ai
                    </button>
                    <button
                      onClick={() => {
                        setImageGenProvider("cloudflare");
                        localStorage.setItem("slidecraft_image_gen_provider", "cloudflare");
                      }}
                      className={`flex-1 py-1.5 rounded text-center border transition text-[11px] ${
                        imageGenProvider === "cloudflare"
                          ? "bg-orange-600/20 border-orange-500 text-orange-300 font-bold"
                          : "bg-[#1E1E1E] border-transparent text-slate-400 hover:text-white"
                      }`}
                    >
                      Cloudflare Worker
                    </button>
                  </div>
                </div>

                {imageGenProvider === "pollinations" && (
                  <div className="space-y-2 bg-[#0A0A0C] border border-[#1A1A1F] rounded p-2.5 font-sans">
                    <div className="space-y-1">
                      <label className="text-slate-500 block font-semibold text-[10px] uppercase">Pollinations API Key</label>
                      <input
                        type="password"
                        value={pollinationsApiKey}
                        onChange={(e) => {
                          setPollinationsApiKey(e.target.value);
                          localStorage.setItem("slidecraft_pollinations_api_key", e.target.value);
                        }}
                        placeholder="sk_..."
                        className="w-full bg-[#141416] border border-[#232328] rounded px-2.5 py-1 text-slate-200 focus:outline-none focus:border-purple-500 font-mono text-[11px]"
                      />
                      <span className="text-[9px] text-slate-500 block mt-0.5">
                        Get your free or paid API key at{" "}
                        <a
                          href="https://enter.pollinations.ai"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-purple-400 hover:underline"
                        >
                          enter.pollinations.ai
                        </a>.
                      </span>
                    </div>
                  </div>
                )}

                {imageGenProvider === "cloudflare" && (
                  <div className="space-y-2 bg-[#0A0A0C] border border-[#1A1A1F] rounded p-2.5 font-sans">
                    <div className="space-y-1">
                      <label className="text-slate-500 block font-semibold text-[10px] uppercase">Worker URL</label>
                      <input
                        type="text"
                        value={cloudflareWorkerUrl}
                        onChange={(e) => {
                          setCloudflareWorkerUrl(e.target.value);
                          localStorage.setItem("slidecraft_cloudflare_worker_url", e.target.value);
                        }}
                        placeholder="https://my-worker.workers.dev"
                        className="w-full bg-[#141416] border border-[#232328] rounded px-2.5 py-1 text-slate-200 focus:outline-none focus:border-orange-500 font-mono text-[11px]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-slate-500 block font-semibold text-[10px] uppercase">Worker API Key</label>
                      <input
                        type="password"
                        value={cloudflareWorkerKey}
                        onChange={(e) => {
                          setCloudflareWorkerKey(e.target.value);
                          localStorage.setItem("slidecraft_cloudflare_worker_key", e.target.value);
                        }}
                        placeholder="Secret key..."
                        className="w-full bg-[#141416] border border-[#232328] rounded px-2.5 py-1 text-slate-200 focus:outline-none focus:border-orange-500 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Keyboard Shortcuts Settings */}
              <div className="space-y-3 pt-3 border-t border-[#1E1E24]">
                <div className="space-y-1">
                  <label className="text-slate-400 block font-semibold text-xs">Keyboard Shortcuts</label>
                  <span className="text-[10px] text-slate-500 block mb-2">Click any shortcut to re-bind it. Press Escape to clear.</span>
                  
                  <div className="space-y-2 bg-[#0A0A0C] border border-[#1A1A1F] rounded p-2.5 max-h-[180px] overflow-y-auto font-sans text-xs scrollbar-thin">
                    {Object.keys(DEFAULT_KEYBINDINGS).map((cmdId) => {
                      const isRecording = activeRecordingKey === cmdId;
                      const combo = keybindings[cmdId as keyof typeof DEFAULT_KEYBINDINGS];
                      
                      const labelMap: Record<string, string> = {
                        bold: "Format Bold",
                        italic: "Format Italic",
                        image: "Upload & Insert Image",
                        video: "Upload & Insert Video",
                        new_slide: "Insert Standard Slide",
                        split_slide: "Insert Split Slide",
                        toggle_ai: "Toggle AI Assistant Panel",
                        command_palette: "Toggle Command Palette",
                        download: "Download PPTX File"
                      };

                      return (
                        <div key={cmdId} className="flex items-center justify-between py-1 border-b border-[#1A1A1F] last:border-0">
                          <span className="text-slate-350 text-[11px]">{labelMap[cmdId] || cmdId}</span>
                          <button
                            onClick={() => {
                              setActiveRecordingKey(isRecording ? null : cmdId);
                            }}
                            className={`px-2.5 py-1 rounded border text-[10px] font-mono transition shadow-sm ${
                              isRecording 
                                ? "bg-purple-650/30 border-purple-500 text-purple-300 font-bold animate-pulse" 
                                : "bg-[#141416] border-[#2D2D36] text-slate-300 hover:border-purple-500 hover:text-white"
                            }`}
                          >
                            {isRecording ? "Press Keys..." : combo || "None"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => {
                  setShowSettingsModal(false);
                  if (editorRef.current && monacoRef.current) {
                    registerCustomKeybindings(editorRef.current, monacoRef.current);
                  }
                }}
                className="bg-purple-600 hover:bg-purple-500 text-white px-5 py-2 rounded-lg text-xs font-semibold transition duration-200"
              >
                Save & Close
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Responsive Bottom Tab Bar (Visible on mobile/Android only) */}
      <div className="md:hidden h-12 border-t border-[#1E1E24] bg-[#0A0A0B] flex items-center justify-around text-xs select-none sticky bottom-0 z-50">
        <button
          onClick={() => {
            setActiveMobileTab("outline");
            setShowSidebar(true);
            setShowPreview(false);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 ${
            activeMobileTab === "outline" ? "text-purple-400 font-semibold" : "text-slate-400"
          }`}
        >
          <Columns className="h-4 w-4" />
          <span className="text-[9px] mt-0.5">Outline</span>
        </button>
        <button
          onClick={() => {
            setActiveMobileTab("editor");
            setShowSidebar(false);
            setShowPreview(false);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 ${
            activeMobileTab === "editor" ? "text-purple-400 font-semibold" : "text-slate-400"
          }`}
        >
          <FileText className="h-4 w-4" />
          <span className="text-[9px] mt-0.5">Editor</span>
        </button>
        <button
          onClick={() => {
            setActiveMobileTab("preview");
            setShowSidebar(false);
            setShowPreview(true);
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 ${
            activeMobileTab === "preview" ? "text-purple-400 font-semibold" : "text-slate-400"
          }`}
        >
          <Layout className="h-4 w-4" />
          <span className="text-[9px] mt-0.5">Preview</span>
        </button>
      </div>

      {/* Command Palette Modal */}
      {showCommandPalette && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-start justify-center pt-[15vh] px-4 animate-fade-in">
          <div className="max-w-lg w-full bg-[#121215] border border-[#23232A] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[50vh]">
            {/* Input Header */}
            <div className="relative flex items-center border-b border-[#23232A]">
              <Search className="absolute left-4 h-4 w-4 text-slate-500" />
              <input
                ref={paletteInputRef}
                type="text"
                value={commandSearch}
                onChange={(e) => {
                  setCommandSearch(e.target.value);
                  setSelectedCommandIndex(0);
                }}
                placeholder="Type a command to search..."
                className="w-full bg-transparent pl-11 pr-4 py-3.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none font-sans"
              />
            </div>

            {/* Commands List */}
            <div className="flex-1 overflow-y-auto py-2">
              {filteredCommands.length > 0 ? (
                filteredCommands.map((cmd, idx) => {
                  const isSelected = idx === selectedCommandIndex;
                  return (
                    <button
                      key={cmd.id}
                      onClick={() => {
                        cmd.action();
                        setShowCommandPalette(false);
                      }}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between text-xs transition border-l-2 ${
                        isSelected
                          ? "bg-purple-600/10 border-purple-500 text-purple-200"
                          : "bg-transparent border-transparent text-slate-400 hover:bg-[#1E1E24]/50 hover:text-slate-200"
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <span className="text-[10px] text-slate-500 font-mono tracking-wider uppercase">{cmd.category}</span>
                        <span className="text-slate-600">•</span>
                        <span className="font-medium text-slate-350">{cmd.name}</span>
                      </div>
                      {cmd.shortcut && (
                        <span className="bg-[#1E1E22] border border-[#2D2D35] text-[9px] font-mono text-slate-400 px-1.5 py-0.5 rounded shadow-sm">
                          {cmd.shortcut}
                        </span>
                      )}
                    </button>
                  );
                })
              ) : (
                <div className="text-slate-600 text-center py-6 text-xs italic">
                  No matching commands found
                </div>
              )}
            </div>

            {/* Help Footer */}
            <div className="bg-[#0D0D10] border-t border-[#1C1C22] px-4 py-2 flex items-center justify-between text-[9px] text-slate-500 select-none">
              <div className="flex items-center space-x-3">
                <span><kbd className="bg-[#1C1C22] px-1 rounded">↑↓</kbd> to navigate</span>
                <span><kbd className="bg-[#1C1C22] px-1 rounded">enter</kbd> to select</span>
              </div>
              <span><kbd className="bg-[#1C1C22] px-1 rounded">esc</kbd> to close</span>
            </div>
          </div>
        </div>
      )}

      {/* Inline AI Prompt Modal */}
      {showInlineAiModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-start justify-center pt-[20vh] px-4 animate-fade-in">
          <div className="max-w-lg w-full bg-[#121215] border border-[#23232A] rounded-xl shadow-2xl overflow-hidden flex flex-col p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Sparkles className="h-4.5 w-4.5 text-purple-400 animate-pulse" />
                <span className="font-bold text-slate-200 text-sm">Ask SlideCraft AI</span>
              </div>
              <button 
                onClick={() => setShowInlineAiModal(false)}
                className="text-slate-500 hover:text-slate-200 transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <div className="space-y-1.5">
              <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Inline Generation Prompt</label>
              <textarea
                value={inlineAiPrompt}
                onChange={(e) => setInlineAiPrompt(e.target.value)}
                placeholder="What would you like the AI Assistant to write at the cursor? (e.g., 'a table comparing insulin types' or 'a bulleted list summarizing antibiotics')"
                rows={3}
                className="w-full bg-[#1A1A20] border border-[#2D2D36] rounded-lg px-3 py-2 text-xs text-slate-250 placeholder-slate-500 focus:outline-none focus:border-purple-500 resize-none font-sans"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleInlineAiGenerate();
                  }
                }}
                autoFocus
              />
              <span className="text-[9px] text-slate-500 block">
                Press <kbd className="bg-[#1C1C22] px-1 rounded">Enter</kbd> to generate, or <kbd className="bg-[#1C1C22] px-1 rounded">Shift + Enter</kbd> for a new line.
              </span>
            </div>

            <div className="flex justify-end space-x-2 pt-2">
              <button
                onClick={() => setShowInlineAiModal(false)}
                className="bg-transparent border border-slate-700 hover:bg-[#1E1E24]/50 text-slate-300 px-4 py-1.5 rounded-lg text-xs font-semibold transition"
              >
                Cancel
              </button>
              <button
                onClick={handleInlineAiGenerate}
                disabled={isGeneratingInline || !inlineAiPrompt.trim()}
                className={`bg-purple-600 hover:bg-purple-500 text-white px-4 py-1.5 rounded-lg text-xs font-semibold transition flex items-center space-x-1.5 ${
                  (isGeneratingInline || !inlineAiPrompt.trim()) ? "opacity-50 cursor-not-allowed" : ""
                }`}
              >
                {isGeneratingInline ? (
                  <>
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    <span>Generating...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3 w-3" />
                    <span>Generate & Insert</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Media Upload Modal */}
      {showMediaModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-start justify-center pt-[20vh] px-4 animate-fade-in">
          <div className="max-w-md w-full bg-[#121215] border border-[#23232A] rounded-xl shadow-2xl overflow-hidden flex flex-col p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                {showMediaModal === "image" ? (
                  <ImageIcon className="h-4.5 w-4.5 text-emerald-400" />
                ) : (
                  <Video className="h-4.5 w-4.5 text-rose-400" />
                )}
                <span className="font-bold text-slate-200 text-sm">
                  {showMediaModal === "image" ? "Upload Local Image" : "Upload Local Video"}
                </span>
              </div>
              <button 
                onClick={() => setShowMediaModal(null)}
                className="text-slate-500 hover:text-slate-200 transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <div className="border border-dashed border-[#2D2D36] bg-[#141418] hover:bg-[#1A1A20] transition rounded-lg p-6 flex flex-col items-center justify-center text-center space-y-3 cursor-pointer animate-pulse"
                 onClick={() => {
                   if (showMediaModal === "image") {
                     document.getElementById("hidden-image-input")?.click();
                   } else {
                     document.getElementById("hidden-video-input")?.click();
                   }
                 }}>
              <Upload className={`h-8 w-8 ${showMediaModal === "image" ? "text-emerald-500/70" : "text-rose-500/70"}`} />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-200">
                  Click to select {showMediaModal === "image" ? "an image" : "a video"} file
                </p>
                <p className="text-[10px] text-slate-500">
                  {showMediaModal === "image" ? "Supports PNG, JPEG, GIF, SVG" : "Supports MP4, WebM, OGG"}
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setShowMediaModal(null)}
                className="bg-transparent border border-slate-700 hover:bg-[#1E1E24]/50 text-slate-300 px-4 py-1.5 rounded-lg text-xs font-semibold transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
