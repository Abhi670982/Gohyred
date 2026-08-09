import pdf from "pdf-parse";
import mammoth from "mammoth";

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
 */
export async function parsePdf(buffer: Buffer): Promise<string> {
  try {
    const data = await withTimeout(
      pdf(buffer),
      PARSE_TIMEOUT_MS,
      "PDF parsing timed out. Please upload a standard text PDF file."
    );
    if (!data || !data.text) {
      console.warn("[Parser] pdf-parse returned empty text — the PDF may be image-only (scanned) with no text layer.");
      return "";
    }
    return data.text;
  } catch (error: any) {
    console.error("[Parser] pdf-parse failed with error:", error?.message || error);
    if (error?.message?.toLowerCase().includes("encrypted") || error?.message?.toLowerCase().includes("password")) {
      throw new Error("This PDF is password-protected. Please upload an unencrypted version.");
    }
    if (error?.message?.includes("timed out")) {
      throw error;
    }
    throw new Error("Failed to parse PDF document. Please verify the file is not corrupted.");
  }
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

