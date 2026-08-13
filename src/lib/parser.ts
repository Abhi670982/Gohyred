import pdf from "pdf-parse";
import mammoth from "mammoth";
import { generateAIMultimodalText } from "./ai-client";

const PARSE_TIMEOUT_MS = 15000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, errorMessage: string): Promise<T> {
  let timeoutId: NodeJS.Timeout;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(errorMessage));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timeoutId);
  });
}

/**
 * Extracts raw text from a PDF Buffer with a 15s timeout limit.
 * Uses pdf-parse first, and falls back to Gemini multimodal OCR if pdf-parse returns < 100 characters.
 */
export async function parsePdf(buffer: Buffer): Promise<string> {
  let pdfData: any = null;
  let parseError: any = null;

  try {
    pdfData = await withTimeout(
      Promise.resolve().then(() => pdf(buffer)),
      PARSE_TIMEOUT_MS,
      "PDF parsing timed out. Please upload a standard text PDF file."
    );
  } catch (error: any) {
    parseError = error;
    console.warn("[Parser] pdf-parse failed with error:", error?.message || error);
    if (error?.message?.toLowerCase().includes("encrypted") || error?.message?.toLowerCase().includes("password")) {
      throw new Error("This PDF is password-protected. Please upload an unencrypted version.");
    }
  }

  const extractedText = pdfData?.text ? pdfData.text.trim() : "";

  // If pdf-parse extracted sufficient readable text (>= 100 chars), return it immediately
  if (extractedText.length >= 100) {
    return pdfData.text;
  }

  // pdf-parse returned empty or insufficient text (< 100 chars) — attempt Gemini OCR fallback
  console.log(`[Parser] pdf-parse extracted insufficient text (${extractedText.length} chars). Attempting Gemini multimodal OCR fallback...`);

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY;
  if (!apiKey) {
    console.warn("[Parser] Gemini OCR fallback skipped: Neither GEMINI_API_KEY nor GOOGLE_GEMINI_API_KEY environment variable is configured.");
    if (parseError) {
      if (parseError?.message?.includes("timed out")) throw parseError;
      throw new Error("Failed to parse PDF document. Please verify the file is not corrupted.");
    }
    return pdfData?.text || "";
  }

  const OCR_PROMPT = `Extract all readable text from this resume document accurately and faithfully.
Preserve the natural reading order and document structure, including:
- Candidate Contact Info (Name, Email, Phone, Location, Links)
- Section Headings (Summary, Experience, Education, Skills, Projects, Certifications)
- Work Experience (Company names, Roles, Dates, Bullet points)
- Technical and Soft Skills
- Education Details (Degrees, Universities, Dates, Grades/GPA)

INSTRUCTIONS:
- Return ONLY the raw extracted text from the document.
- Do NOT summarize, score, analyze, rewrite, or comment on the resume.
- Do NOT include markdown code blocks or explanations outside of the extracted text.`;

  try {
    const base64Data = buffer.toString("base64");
    const ocrText = await withTimeout(
      generateAIMultimodalText(
        OCR_PROMPT,
        { mimeType: "application/pdf", data: base64Data },
        { allowed: true, provider: "gemini", key: apiKey }
      ),
      PARSE_TIMEOUT_MS,
      "Gemini OCR parsing timed out."
    );

    if (ocrText && ocrText.trim().length >= 100) {
      console.log(`[Parser] Gemini OCR fallback succeeded. Extracted ${ocrText.trim().length} characters.`);
      return ocrText.trim();
    } else {
      console.warn(`[Parser] Gemini OCR fallback completed but returned insufficient text (${ocrText ? ocrText.trim().length : 0} chars).`);
    }
  } catch (ocrError: any) {
    console.error("[Parser] Gemini OCR fallback failed:", ocrError?.message || ocrError);
  }

  if (parseError) {
    if (parseError?.message?.includes("timed out")) throw parseError;
    throw new Error("Failed to parse PDF document. Please verify the file is not corrupted.");
  }

  return pdfData?.text || "";
}


/**
 * Extracts raw text from a DOCX Buffer with a 15s timeout limit.
 */
export async function parseDocx(buffer: Buffer): Promise<string> {
  try {
    const result = await withTimeout(
      mammoth.extractRawText({ buffer }),
      PARSE_TIMEOUT_MS,
      "DOCX parsing timed out. Please upload a standard DOCX document."
    );
    return result.value || "";
  } catch (error: any) {
    console.error("Error parsing DOCX file:", error?.message || error);
    if (error?.message?.includes("timed out")) {
      throw error;
    }
    throw new Error("Failed to parse DOCX document. Please verify the file is not corrupted.");
  }
}

