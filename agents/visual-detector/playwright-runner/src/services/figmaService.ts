import axios, { AxiosInstance } from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { getEnvConfig } from '../config/envConfig';
import { info, debug, error as logError, warn } from '../config/logger';

/**
 * Figma API Service
 * Handles Figma API interactions with local caching
 */
export class FigmaService {
  private axiosInstance: AxiosInstance;
  private baselineDir: string;
  private cacheEnabled: boolean;

  constructor() {
    const config = getEnvConfig();
    this.cacheEnabled = config.enableFigmaCache;
    this.baselineDir = path.resolve('./baseline');

    // Create baseline directory if it doesn't exist
    if (!fs.existsSync(this.baselineDir)) {
      fs.mkdirSync(this.baselineDir, { recursive: true });
      debug(`Created baseline directory: ${this.baselineDir}`);
    }

    // Initialize axios with Figma API headers
    this.axiosInstance = axios.create({
      baseURL: 'https://api.figma.com/v1',
      headers: {
        'X-Figma-Token': config.figmaToken,
      },
      timeout: 30000,
    });
  }

  /**
   * Fetch Figma file metadata
   */
  async getFileMetadata(): Promise<any> {
    try {
      const config = getEnvConfig();
      info(`Fetching Figma file metadata for file: ${config.figmaFileKey}`);

      const response = await this.axiosInstance.get(`/files/${config.figmaFileKey}`);
      debug('✓ Figma file metadata fetched successfully');
      return response.data;
    } catch (err) {
      logError(`Failed to fetch Figma file metadata: ${err.message}`);
      throw err;
    }
  }

  /**
   * Fetch Figma image for given node ID with caching
   * @param nodeId Figma node ID (normalized with ":")
   * @param scale Scale factor for image (1, 2, 3, 4)
   * @param format Image format (png, jpg, svg, pdf)
   * @returns Path to saved image file
   */
  async fetchFigmaImage(
    nodeId: string,
    fileName: string,
    scale: number = 2,
    format: 'png' | 'jpg' | 'svg' | 'pdf' = 'png'
  ): Promise<string> {
    const config = getEnvConfig();
    const filePath = path.join(this.baselineDir, `${fileName}.${format}`);

    // Check cache first
    if (this.cacheEnabled && fs.existsSync(filePath)) {
      info(`✓ Cache HIT: Using existing baseline image: ${filePath}`);
      return filePath;
    }

    try {
      info(`Fetching Figma image for node: ${nodeId} (scale: ${scale}x)`);

      // Get image render URL
      const imageResponse = await this.axiosInstance.get('/images/' + config.figmaFileKey, {
        params: {
          ids: nodeId,
          scale: scale,
          format: format,
        },
      });

      if (!imageResponse.data.images || !imageResponse.data.images[nodeId]) {
        throw new Error(`No image URL returned for node: ${nodeId}`);
      }

      const imageUrl = imageResponse.data.images[nodeId];
      debug(`Got image URL from Figma: ${imageUrl}`);

      // Download image
      const imageData = await axios.get(imageUrl, {
        responseType: 'arraybuffer',
        timeout: 30000,
      });

      // Save to disk
      fs.writeFileSync(filePath, imageData.data);
      info(`✓ Fresh FETCH: Figma image saved to: ${filePath}`);

      return filePath;
    } catch (err) {
      logError(`Failed to fetch Figma image: ${err.message}`);
      throw err;
    }
  }

  /**
   * Get node details from Figma file
   */
  async getNodeDetails(nodeId: string): Promise<any> {
    try {
      const config = getEnvConfig();
      debug(`Fetching node details for: ${nodeId}`);

      const response = await this.axiosInstance.get(`/files/${config.figmaFileKey}/nodes`, {
        params: {
          ids: nodeId,
        },
      });

      return response.data.nodes[nodeId];
    } catch (err) {
      logError(`Failed to fetch node details: ${err.message}`);
      throw err;
    }
  }

  /**
   * Normalize Figma node ID
   * Replaces "-" and "%3A" with ":"
   */
  static normalizeNodeId(nodeId: string): string {
    return nodeId.replace(/(-|%3A)/g, ':');
  }

  /**
   * Clear baseline cache
   */
  clearCache(): void {
    if (fs.existsSync(this.baselineDir)) {
      const files = fs.readdirSync(this.baselineDir);
      files.forEach((file) => {
        fs.unlinkSync(path.join(this.baselineDir, file));
      });
      info('✓ Baseline cache cleared');
    }
  }
}

// Singleton instance
let figmaServiceInstance: FigmaService | null = null;

export function initFigmaService(): FigmaService {
  if (!figmaServiceInstance) {
    figmaServiceInstance = new FigmaService();
  }
  return figmaServiceInstance;
}

export function getFigmaService(): FigmaService {
  if (!figmaServiceInstance) {
    figmaServiceInstance = initFigmaService();
  }
  return figmaServiceInstance;
}
