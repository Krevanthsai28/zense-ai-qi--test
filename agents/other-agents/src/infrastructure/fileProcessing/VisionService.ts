/**
 * Vision Service
 * Provides image analysis using Gemini Vision API and OCR using Tesseract.js
 */

import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from '@google/generative-ai';

// Gemini configuration for vision tasks
const VISION_CONFIG = {
  model: 'gemini-2.0-flash',
  temperature: 0.1,
  maxOutputTokens: 4000,
};

const SAFETY_SETTINGS = [
  { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
];

export interface ImageAnalysisResult {
  description: string;
  extractedText?: string;
  detectedElements?: string[];
  confidence: number;
  analysisType: 'vision' | 'ocr' | 'combined';
}

export interface VisionOptions {
  /** Use Gemini Vision for image understanding */
  useVision?: boolean;
  /** Use OCR for text extraction */
  useOcr?: boolean;
  /** Custom prompt for vision analysis */
  customPrompt?: string;
  /** Language for OCR (default: 'eng') */
  ocrLanguage?: string;
}

const DEFAULT_OPTIONS: VisionOptions = {
  useVision: true,
  useOcr: false,
  ocrLanguage: 'eng',
};

/**
 * VisionService - Handles image analysis and OCR
 */
export class VisionService {
  private genAI: GoogleGenerativeAI | null = null;
  private tesseractWorker: any = null;

  constructor() {
    // Initialize Gemini if API key is available
    if (process.env.GOOGLE_API_KEY) {
      this.genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);
    }
  }

  /**
   * Initialize Tesseract worker (lazy loading)
   */
  private async getTesseractWorker(): Promise<any> {
    if (!this.tesseractWorker) {
      const Tesseract = await import('tesseract.js');
      this.tesseractWorker = await Tesseract.createWorker('eng');
    }
    return this.tesseractWorker;
  }

  /**
   * Analyze an image using Gemini Vision
   */
  async analyzeWithVision(
    imageBase64: string,
    mimeType: string,
    customPrompt?: string
  ): Promise<ImageAnalysisResult> {
    if (!this.genAI) {
      throw new Error('Gemini API key not configured');
    }

    const model = this.genAI.getGenerativeModel({
      model: VISION_CONFIG.model,
      generationConfig: {
        temperature: VISION_CONFIG.temperature,
        maxOutputTokens: VISION_CONFIG.maxOutputTokens,
      },
      safetySettings: SAFETY_SETTINGS,
    });

    const prompt = customPrompt || `Analyze this image comprehensively. Provide:
1. A detailed description of what the image contains
2. Any text visible in the image (extract it verbatim)
3. If it's a diagram, chart, or flowchart, describe its structure and content
4. If it's a screenshot of a UI, describe the interface elements
5. If it contains data/tables, extract the data in a structured format
6. Any other relevant information

Be thorough and precise. If there is text, make sure to extract ALL of it.`;

    try {
      console.log('🔍 Analyzing image with Gemini Vision...');
      
      const result = await model.generateContent([
        prompt,
        {
          inlineData: {
            mimeType: mimeType,
            data: imageBase64,
          },
        },
      ]);

      const response = await result.response;
      const text = response.text();

      console.log('✅ Vision analysis complete, response length:', text.length);

      return {
        description: text,
        confidence: 0.95,
        analysisType: 'vision',
      };
    } catch (error) {
      console.error('❌ Gemini Vision error:', error);
      throw new Error(`Vision analysis failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Extract text from an image using Tesseract OCR
   */
  async extractTextWithOcr(
    imageBase64: string,
    language: string = 'eng'
  ): Promise<ImageAnalysisResult> {
    try {
      console.log('📝 Extracting text with Tesseract OCR...');
      
      const worker = await this.getTesseractWorker();
      
      // Convert base64 to buffer for Tesseract
      const imageBuffer = Buffer.from(imageBase64, 'base64');
      
      const { data } = await worker.recognize(imageBuffer);
      
      console.log('✅ OCR complete, confidence:', data.confidence);

      return {
        description: `Extracted text from image using OCR`,
        extractedText: data.text.trim(),
        confidence: data.confidence / 100,
        analysisType: 'ocr',
      };
    } catch (error) {
      console.error('❌ Tesseract OCR error:', error);
      throw new Error(`OCR extraction failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Comprehensive image analysis combining Vision and OCR
   */
  async analyzeImage(
    imageBase64: string,
    mimeType: string,
    options?: VisionOptions
  ): Promise<ImageAnalysisResult> {
    const opts = { ...DEFAULT_OPTIONS, ...options };

    // If both are disabled, default to vision
    if (!opts.useVision && !opts.useOcr) {
      opts.useVision = true;
    }

    // Vision only
    if (opts.useVision && !opts.useOcr) {
      return this.analyzeWithVision(imageBase64, mimeType, opts.customPrompt);
    }

    // OCR only
    if (opts.useOcr && !opts.useVision) {
      return this.extractTextWithOcr(imageBase64, opts.ocrLanguage);
    }

    // Combined: Vision + OCR
    console.log('🔄 Running combined Vision + OCR analysis...');
    
    const [visionResult, ocrResult] = await Promise.allSettled([
      this.analyzeWithVision(imageBase64, mimeType, opts.customPrompt),
      this.extractTextWithOcr(imageBase64, opts.ocrLanguage),
    ]);

    let description = '';
    let extractedText = '';
    let confidence = 0;

    if (visionResult.status === 'fulfilled') {
      description = visionResult.value.description;
      confidence = visionResult.value.confidence;
    }

    if (ocrResult.status === 'fulfilled' && ocrResult.value.extractedText) {
      extractedText = ocrResult.value.extractedText;
      // Average confidence if both succeeded
      if (visionResult.status === 'fulfilled') {
        confidence = (confidence + ocrResult.value.confidence) / 2;
      } else {
        confidence = ocrResult.value.confidence;
      }
    }

    // Combine results
    let combinedDescription = description;
    if (extractedText && !description.includes(extractedText.substring(0, 50))) {
      combinedDescription += `\n\n## OCR Extracted Text:\n${extractedText}`;
    }

    return {
      description: combinedDescription,
      extractedText,
      confidence,
      analysisType: 'combined',
    };
  }

  /**
   * Batch analyze multiple images
   */
  async analyzeImages(
    images: Array<{ base64: string; mimeType: string; filename?: string }>,
    options?: VisionOptions
  ): Promise<Array<{ filename?: string; result: ImageAnalysisResult; error?: string }>> {
    const results: Array<{ filename?: string; result: ImageAnalysisResult; error?: string }> = [];

    for (const image of images) {
      try {
        const result = await this.analyzeImage(image.base64, image.mimeType, options);
        results.push({ filename: image.filename, result });
      } catch (error) {
        results.push({
          filename: image.filename,
          result: {
            description: '',
            confidence: 0,
            analysisType: 'vision',
          },
          error: error instanceof Error ? error.message : 'Analysis failed',
        });
      }
    }

    return results;
  }

  /**
   * Cleanup resources
   */
  async cleanup(): Promise<void> {
    if (this.tesseractWorker) {
      await this.tesseractWorker.terminate();
      this.tesseractWorker = null;
    }
  }
}

// Singleton instance
export const visionService = new VisionService();

/**
 * Convenience function for quick image analysis
 */
export async function analyzeImage(
  imageBase64: string,
  mimeType: string,
  options?: VisionOptions
): Promise<ImageAnalysisResult> {
  return visionService.analyzeImage(imageBase64, mimeType, options);
}

/**
 * Convenience function for Gemini Vision analysis
 */
export async function describeImage(
  imageBase64: string,
  mimeType: string,
  customPrompt?: string
): Promise<string> {
  const result = await visionService.analyzeWithVision(imageBase64, mimeType, customPrompt);
  return result.description;
}

/**
 * Convenience function for OCR
 */
export async function extractTextFromImage(
  imageBase64: string,
  language: string = 'eng'
): Promise<string> {
  const result = await visionService.extractTextWithOcr(imageBase64, language);
  return result.extractedText || '';
}
