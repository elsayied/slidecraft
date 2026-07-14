import pptxgen from "pptxgenjs";

export interface BulletItem {
  text: string;
  indent: number;
}

export interface TableData {
  headers: string[];
  rows: string[][];
}

export interface SlideData {
  title: string;
  layout: "standard" | "split";
  leftBullets: BulletItem[];
  rightBullets: BulletItem[];
  leftTable?: TableData;
  rightTable?: TableData;
}

/**
 * Parses the Markdown text into structured slide data.
 */
export function parseMarkdownToSlides(markdown: string): SlideData[] {
  // Split by "---" on its own line (with optional trailing/leading spaces)
  const rawSlides = markdown.split(/\r?\n\s*---\s*\r?\n/);
  const slides: SlideData[] = [];

  for (const rawSlide of rawSlides) {
    if (!rawSlide.trim()) continue;

    const lines = rawSlide.split(/\r?\n/);
    let title = "";
    let layout: "standard" | "split" = "standard";
    const leftBullets: BulletItem[] = [];
    const rightBullets: BulletItem[] = [];
    let leftTable: TableData | undefined;
    let rightTable: TableData | undefined;
    let inRightColumn = false;

    if (rawSlide.includes("<!-- layout: split -->")) {
      layout = "split";
    }

    let inCodeBlock = false;
    let codeBlockType = "";
    let codeBlockLines: string[] = [];

    // Table parsing states
    let inTable = false;
    let currentTableHeader: string[] = [];
    let currentTableRows: string[][] = [];

    const flushTable = () => {
      if (!inTable) return;
      if (currentTableRows.length > 0 || currentTableHeader.length > 0) {
        const tableObj = {
          headers: currentTableHeader,
          rows: currentTableRows
        };
        if (inRightColumn && layout === "split") {
          rightTable = tableObj;
        } else {
          leftTable = tableObj;
        }
      }
      inTable = false;
      currentTableHeader = [];
      currentTableRows = [];
    };

    for (const line of lines) {
      const trimmedLine = line.trim();

      // Check for code block boundary
      if (trimmedLine.startsWith("```")) {
        flushTable();
        if (inCodeBlock) {
          inCodeBlock = false;
          const codeBlockText = codeBlockLines.join("\n");
          const specialText = `\`\`\`${codeBlockType}\n${codeBlockText}\n\`\`\``;
          
          if (inRightColumn && layout === "split") {
            rightBullets.push({ text: specialText, indent: 0 });
          } else {
            leftBullets.push({ text: specialText, indent: 0 });
          }
          codeBlockLines = [];
        } else {
          inCodeBlock = true;
          codeBlockType = trimmedLine.slice(3).trim();
        }
        continue;
      }

      if (inCodeBlock) {
        codeBlockLines.push(line);
        continue;
      }

      // Check for table row
      const isTableRow = trimmedLine.startsWith("|") && trimmedLine.includes("|");
      if (isTableRow) {
        const rawCells = trimmedLine.split("|").map(c => c.trim());
        const cells = rawCells.slice(
          trimmedLine.startsWith("|") ? 1 : 0,
          trimmedLine.endsWith("|") ? rawCells.length - 1 : rawCells.length
        );

        const isSeparator = cells.length > 0 && cells.every(c => c.match(/^[ :-]+$/) && c.includes("-"));
        
        if (isSeparator) {
          if (currentTableRows.length > 0) {
            currentTableHeader = currentTableRows.pop() || [];
          }
        } else {
          currentTableRows.push(cells);
          if (!inTable) {
            inTable = true;
          }
        }
        continue;
      } else {
        flushTable();
      }

      // Check for column container markers
      if (trimmedLine === "::: right") {
        inRightColumn = true;
        continue;
      }
      if (trimmedLine === ":::") {
        inRightColumn = false;
        continue;
      }

      // Check for Slide Title (H1)
      if (trimmedLine.startsWith("# ")) {
        if (!title) {
          title = trimmedLine.substring(2).trim();
          continue;
        }
      }

      // Ignore the layout directive in content parsing
      if (trimmedLine.startsWith("<!--") && trimmedLine.includes("layout:")) {
        continue;
      }

      // Match list item bullets (e.g. "- Text" or "  * Text")
      const listMatch = line.match(/^(\s*)([-*])\s+(.*)$/);
      if (listMatch) {
        const leadingSpaces = listMatch[1].length;
        const text = listMatch[3].trim();
        const indent = Math.max(0, Math.floor(leadingSpaces / 2));

        if (inRightColumn && layout === "split") {
          rightBullets.push({ text, indent });
        } else {
          leftBullets.push({ text, indent });
        }
      } else if (trimmedLine !== "") {
        const cleanText = trimmedLine.startsWith("#") ? trimmedLine.replace(/^#+\s+/, "") : trimmedLine;
        if (inRightColumn && layout === "split") {
          rightBullets.push({ text: cleanText, indent: 0 });
        } else {
          leftBullets.push({ text: cleanText, indent: 0 });
        }
      }
    }

    flushTable();

    slides.push({
      title: title || "Untitled Slide",
      layout,
      leftBullets,
      rightBullets,
      leftTable,
      rightTable,
    });
  }

  return slides;
}

/**
 * Initializes and configures the pptxgenjs instance with master slides.
 */
function createPptxInstance(theme: "light" | "dark" = "light"): pptxgen {
  const pptx = new pptxgen();

  // Set widescreen presentation format (13.3 x 7.5 inches) to match coordinate design
  pptx.layout = "LAYOUT_WIDE";

  const isDark = theme === "dark";
  const bgFill = isDark ? "000000" : "FFFFFF";
  const titleColor = isDark ? "F8FAFC" : "1E293B"; // slate-50 vs slate-800
  const bodyColor = isDark ? "CBD5E1" : "334155";  // slate-300 vs slate-700

  // Define STANDARD_SLIDE Layout
  pptx.defineSlideMaster({
    title: "STANDARD_SLIDE",
    background: { fill: bgFill },
    objects: [
      {
        placeholder: {
          options: {
            name: "title",
            type: "title",
            x: 0.8,
            y: 0.6,
            w: 11.7,
            h: 1.0,
            fontSize: 36,
            bold: true,
            color: titleColor,
            fontFace: "Calibri",
            valign: "middle",
          },
          text: "Slide Title",
        },
      },
      {
        placeholder: {
          options: {
            name: "standard_body",
            type: "body",
            x: 0.8,
            y: 1.8,
            w: 11.7,
            h: 4.8,
            fontSize: 18,
            color: bodyColor,
            fontFace: "Calibri",
            valign: "top",
          },
          text: "Slide Body Content",
        },
      },
    ],
  });

  // Define SPLIT_SLIDE Layout
  pptx.defineSlideMaster({
    title: "SPLIT_SLIDE",
    background: { fill: bgFill },
    objects: [
      {
        placeholder: {
          options: {
            name: "title",
            type: "title",
            x: 0.8,
            y: 0.6,
            w: 11.7,
            h: 1.0,
            fontSize: 36,
            bold: true,
            color: titleColor,
            fontFace: "Calibri",
            valign: "middle",
          },
          text: "Slide Title",
        },
      },
      {
        placeholder: {
          options: {
            name: "left_col",
            type: "body",
            x: 0.8,
            y: 1.8,
            w: 5.6,
            h: 4.8,
            fontSize: 18,
            color: bodyColor,
            fontFace: "Calibri",
            valign: "top",
          },
          text: "Left Column Content",
        },
      },
      {
        placeholder: {
          options: {
            name: "right_col",
            type: "body",
            x: 6.9,
            y: 1.8,
            w: 5.6,
            h: 4.8,
            fontSize: 18,
            color: bodyColor,
            fontFace: "Calibri",
            valign: "top",
          },
          text: "Right Column Content",
        },
      },
    ],
  });

  return pptx;
}

interface TextRun {
  text: string;
  options?: {
    bold?: boolean;
    color?: string;
    fontFace?: string;
    animate?: { type: string; speed?: string };
  };
}

function parseTextRuns(text: string): TextRun[] {
  // Wrap text in a span root element
  const wrapped = `<span>${text}</span>`;
  
  // Use browser-native DOMParser to parse standard font and HTML style structures
  const parser = new DOMParser();
  const doc = parser.parseFromString(wrapped, "text/html");
  const root = doc.body.firstChild as HTMLElement;
  
  if (!root) return [{ text }];
  
  const runs: TextRun[] = [];
  
  const traverse = (node: Node, parentOptions: any = {}) => {
    for (let i = 0; i < node.childNodes.length; i++) {
      const child = node.childNodes[i];
      const currentOptions = { ...parentOptions };
      
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.textContent) {
          const textContent = child.textContent;
          // Split on markdown bold elements
          const boldParts = textContent.split(/(\*\*.*?\*\*)/g);
          
          for (const part of boldParts) {
            if (part.startsWith("**") && part.endsWith("**")) {
              runs.push({
                text: part.slice(2, -2),
                options: { ...currentOptions, bold: true }
              });
            } else if (part) {
              runs.push({
                text: part,
                options: currentOptions
              });
            }
          }
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (el.tagName.toLowerCase() === "font") {
          const face = el.getAttribute("face");
          const color = el.getAttribute("color");
          
          if (face) {
            currentOptions.fontFace = face;
          }
          if (color) {
            let hex = color.replace("#", "");
            if (hex.length === 3) {
              hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
            }
            currentOptions.color = hex;
          }
        } else if (el.tagName.toLowerCase() === "animate") {
          const type = el.getAttribute("type") || "fade";
          currentOptions.animate = { type, speed: "medium" };
        }
        
        traverse(child, currentOptions);
      }
    }
  };
  
  traverse(root);
  return runs;
}

/**
 * Generates and triggers local download of a PPTX presentation from markdown text.
 */
export function generatePptx(
  markdown: string,
  fileName: string = "presentation.pptx",
  images: Record<string, string> = {},
  theme: "light" | "dark" = "light",
  mermaidSvgs: Record<string, string> = {}
) {
  const slidesData = parseMarkdownToSlides(markdown);
  const pptx = createPptxInstance(theme);

  for (const slideData of slidesData) {
    const isSplit = slideData.layout === "split";
    const masterName = isSplit ? "SPLIT_SLIDE" : "STANDARD_SLIDE";

    const slide = pptx.addSlide({ masterName });

    // Set title
    slide.addText(slideData.title, { placeholder: "title" });

    const processColumn = (bullets: BulletItem[], placeholderName: string) => {
      // 1. Separate images and text
      const textBullets: BulletItem[] = [];
      const imageBullets: BulletItem[] = [];

      for (const bullet of bullets) {
        const imgMatch = bullet.text.match(/^!\[(.*?)\]\((.*?)\)$/);
        const isMermaid = bullet.text.startsWith("```mermaid");
        if ((imgMatch && images[imgMatch[2]]) || isMermaid) {
          imageBullets.push(bullet);
        } else {
          textBullets.push(bullet);
        }
      }

      // 2. Add text objects
      if (textBullets.length > 0) {
        const textObjects: pptxgen.TextProps[] = [];
        let firstAnimation: any = undefined;
        
        for (let i = 0; i < textBullets.length; i++) {
          const bullet = textBullets[i];
          const runs = parseTextRuns(bullet.text);
          
          for (let r = 0; r < runs.length; r++) {
            const run = runs[r];
            const isFirstRun = r === 0;
            
            if (run.options?.animate && !firstAnimation) {
              firstAnimation = run.options.animate;
            }

            textObjects.push({
              text: run.text,
              options: {
                bullet: isFirstRun ? true : undefined,
                indentLevel: isFirstRun ? bullet.indent : undefined,
                fontSize: bullet.indent === 0 ? 18 : bullet.indent === 1 ? 16 : 14,
                color: theme === "dark" ? "CBD5E1" : "334155",
                fontFace: run.options?.fontFace,
                bold: run.options?.bold,
                breakLine: (isFirstRun && i > 0) ? true : undefined,
              } as any,
            });
          }
        }
        
        slide.addText(textObjects, { 
          placeholder: placeholderName,
          animate: firstAnimation
        } as any);
      }

      // 3. Add images
      for (const imgBullet of imageBullets) {
        const imgMatch = imgBullet.text.match(/^!\[(.*?)\]\((.*?)\)$/);
        const isMermaid = imgBullet.text.startsWith("```mermaid");
        
        if (imgMatch) {
          const base64Url = images[imgMatch[2]];
          const rawBase64 = base64Url.replace(/^data:image\/\w+;base64,/, "");
          slide.addImage({ data: rawBase64, placeholder: placeholderName });
        } else if (isMermaid) {
          const base64Url = mermaidSvgs[imgBullet.text];
          if (base64Url) {
            const rawBase64 = base64Url.replace(/^data:image\/\w+;base64,/, "");
            slide.addImage({ data: rawBase64, placeholder: placeholderName } as any);
          }
        }
      }
    };

    const renderPptxTable = (tableData: TableData | undefined, colType: "left" | "right" | "standard", textBulletsLength: number) => {
      if (!tableData || tableData.rows.length === 0) return;

      const formattedRows: any[] = [];

      // Header row
      if (tableData.headers && tableData.headers.length > 0) {
        const headerRow = tableData.headers.map(h => ({
          text: h,
          options: {
            bold: true,
            fill: { color: theme === "dark" ? "1E1E24" : "E2E8F0" },
            color: theme === "dark" ? "FFFFFF" : "0F172A",
            fontSize: 11,
            align: "left" as const,
            valign: "middle" as const,
          }
        }));
        formattedRows.push(headerRow);
      }

      // Data rows
      for (const row of tableData.rows) {
        const dataRow = row.map(cell => ({
          text: cell,
          options: {
            fill: { color: theme === "dark" ? "121214" : "FFFFFF" },
            color: theme === "dark" ? "CBD5E1" : "334155",
            fontSize: 10,
            align: "left" as const,
            valign: "middle" as const,
          }
        }));
        formattedRows.push(dataRow);
      }

      // Coordinates based on column type
      let x = 0.8;
      let w = 11.7;
      if (colType === "left") {
        x = 0.8;
        w = 5.6;
      } else if (colType === "right") {
        x = 6.9;
        w = 5.6;
      }

      // Estimate Y based on bullets length (prevent overlap)
      const y = 1.6 + Math.min(3.5, textBulletsLength * 0.45);

      slide.addTable(formattedRows, {
        x,
        y,
        w,
        border: { pt: 1, color: theme === "dark" ? "2D2D35" : "CBD5E1" }
      });
    };

    if (isSplit) {
      processColumn(slideData.leftBullets, "left_col");
      processColumn(slideData.rightBullets, "right_col");
      renderPptxTable(slideData.leftTable, "left", slideData.leftBullets.length);
      renderPptxTable(slideData.rightTable, "right", slideData.rightBullets.length);
    } else {
      processColumn(slideData.leftBullets, "standard_body");
      renderPptxTable(slideData.leftTable, "standard", slideData.leftBullets.length);
    }
  }

  // Trigger file download
  pptx.writeFile({ fileName });
}
