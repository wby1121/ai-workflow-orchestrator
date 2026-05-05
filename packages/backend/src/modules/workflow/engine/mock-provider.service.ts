import { Injectable, Logger } from '@nestjs/common';

/**
 * Score output returned by the mock provider.
 */
export interface MockScore {
  aestheticScore: number;
  faceSimilarity: number;
  styleMatch: number;
  overallScore: number;
}

/**
 * Image generation result from the mock provider.
 */
export interface MockImageResult {
  assets: Array<{
    id: string;
    url: string;
    width: number;
    height: number;
    format: string;
    contentHash: string;
  }>;
  seed: number;
  modelId: string;
  generationTimeMs: number;
  cost: number;
  score: MockScore;
}

/**
 * Video generation result from the mock provider.
 */
export interface MockVideoResult {
  assets: Array<{
    id: string;
    url: string;
    width: number;
    height: number;
    format: string;
    duration: number;
    contentHash: string;
  }>;
  seed: number;
  modelId: string;
  generationTimeMs: number;
  cost: number;
  score: MockScore;
}

/**
 * Text / LLM generation result from the mock provider.
 */
export interface MockTextResult {
  text: string;
  modelId: string;
  generationTimeMs: number;
  cost: number;
  score: MockScore;
}

/**
 * Mock provider service that simulates AI model provider responses.
 *
 * Used for development, testing, and demo purposes. Returns deterministic
 * placeholder results with realistic-looking structure and timing.
 *
 * In production, this service would be replaced by actual provider adapters
 * (Stability AI, RunwayML, OpenAI, etc.).
 */
@Injectable()
export class MockProviderService {
  private readonly logger = new Logger(MockProviderService.name);

  /**
   * Generate a mock image based on the provided parameters.
   */
  async generateImage(params: {
    prompt: string;
    negativePrompt?: string;
    width?: number;
    height?: number;
    seed?: number;
    modelId?: string;
    [key: string]: unknown;
  }): Promise<MockImageResult> {
    const seed = params.seed ?? Math.floor(Math.random() * 999999);
    const modelId = params.modelId ?? 'flux-1.1-pro';
    const width = params.width ?? 1024;
    const height = params.height ?? 1024;
    const format = 'png';

    // Simulate generation delay (200-1000ms)
    const delay = 200 + Math.random() * 800;
    await this.sleep(delay);

    const contentHash = this.generateContentHash(params.prompt, seed);
    const assetId = this.generateId();

    const score = this.generateScore();

    this.logger.debug(
      `Mock image generated: seed=${seed}, model=${modelId}, ${width}x${height}, delay=${Math.round(delay)}ms, score=${score.overallScore}`,
    );

    return {
      assets: [
        {
          id: assetId,
          url: `https://picsum.photos/seed/${seed}/${width}/${height}`,
          width,
          height,
          format,
          contentHash,
        },
      ],
      seed,
      modelId,
      generationTimeMs: Math.round(delay),
      cost: 0.04 + Math.random() * 0.03,
      score,
    };
  }

  /**
   * Generate a mock video based on the provided parameters.
   */
  async generateVideo(params: {
    prompt: string;
    negativePrompt?: string;
    width?: number;
    height?: number;
    fps?: number;
    frameCount?: number;
    seed?: number;
    modelId?: string;
    inputFrames?: string[];
    [key: string]: unknown;
  }): Promise<MockVideoResult> {
    const seed = params.seed ?? Math.floor(Math.random() * 999999);
    const modelId = params.modelId ?? 'stable-video-diffusion';
    const width = params.width ?? 1024;
    const height = params.height ?? 576;
    const format = 'mp4';
    const duration = params.frameCount && params.fps
      ? params.frameCount / params.fps
      : 2.0;

    // Simulate generation delay (500-2000ms)
    const delay = 500 + Math.random() * 1500;
    await this.sleep(delay);

    const contentHash = this.generateContentHash(params.prompt, seed);
    const assetId = this.generateId();

    const score = this.generateScore();

    this.logger.debug(
      `Mock video generated: seed=${seed}, model=${modelId}, ${width}x${height}, ${duration}s, delay=${Math.round(delay)}ms, score=${score.overallScore}`,
    );

    return {
      assets: [
        {
          id: assetId,
          url: `https://www.w3schools.com/html/mov_bbb.mp4`,
          width,
          height,
          format,
          duration,
          contentHash,
        },
      ],
      seed,
      modelId,
      generationTimeMs: Math.round(delay),
      cost: 0.1 + Math.random() * 0.15,
      score,
    };
  }

  /**
   * Generate mock LLM / text output.
   */
  async generateText(params: {
    prompt: string;
    modelId?: string;
    temperature?: number;
    maxTokens?: number;
    systemPrompt?: string;
    [key: string]: unknown;
  }): Promise<MockTextResult> {
    const modelId = params.modelId ?? 'gpt-4o';
    const maxTokens = params.maxTokens ?? 1024;

    // Simulate LLM generation delay (100-500ms)
    const delay = 100 + Math.random() * 400;
    await this.sleep(delay);

    const mockText = this.generateMockText(params.prompt, maxTokens);
    const score = this.generateScore();

    this.logger.debug(
      `Mock text generated: model=${modelId}, len=${mockText.length}, delay=${Math.round(delay)}ms`,
    );

    return {
      text: mockText,
      modelId,
      generationTimeMs: Math.round(delay),
      cost: 0.01 + (maxTokens / 1000) * 0.01,
      score,
    };
  }

  // ─── Private Helpers ──────────────────────────────────────────

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private generateContentHash(prompt: string, seed: number): string {
    // DJB2a-like hash for deterministic content addressing
    const input = `${prompt}:${seed}`;
    let hash = 5381;
    for (let i = 0; i < input.length; i++) {
      hash = ((hash << 5) ^ hash ^ input.charCodeAt(i)) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  }

  private generateId(): string {
    // Simple UUID v4 mock
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  private generateScore(): MockScore {
    const aestheticScore = 6 + Math.random() * 3; // 6-9
    const faceSimilarity = 0.5 + Math.random() * 0.4; // 0.5-0.9
    const styleMatch = 0.5 + Math.random() * 0.4; // 0.5-0.9
    const overallScore =
      (aestheticScore / 9) * 0.4 +
      faceSimilarity * 0.3 +
      styleMatch * 0.3;
    return {
      aestheticScore: Math.round(aestheticScore * 10) / 10,
      faceSimilarity: Math.round(faceSimilarity * 100) / 100,
      styleMatch: Math.round(styleMatch * 100) / 100,
      overallScore: Math.round(overallScore * 100),
    };
  }

  private generateMockText(prompt: string, maxTokens: number): string {
    const promptWords = prompt.split(/\s+/).filter(Boolean);
    const keyTerms = promptWords.slice(0, 5).join(', ');

    const templates = [
      `Generated screenplay based on: "${keyTerms}".\n\nINT. STUDIO - DAY\n\nA cinematic scene unfolds with careful attention to lighting and composition. The camera slowly pans across the set, revealing intricate details that bring the story to life.\n\nFADE OUT.`,
      `Character analysis for: "${keyTerms}".\n\nPROTAGONIST: A complex individual driven by conflicting motives. Their journey takes them through unexpected challenges that test their resolve and reshape their understanding of the world around them.\n\nANTAGONIST: A formidable presence whose actions, while antagonistic, stem from understandable motivations.`,
      `Scene breakdown for: "${keyTerms}".\n\nScene 1: Establishing shot of the environment. Duration: 5 seconds.\nScene 2: Medium shot of the protagonist entering frame. Duration: 8 seconds.\nScene 3: Close-up revealing emotional reaction. Duration: 4 seconds.\nScene 4: Wide shot showing the full context. Duration: 6 seconds.`,
    ];

    return templates[Math.floor(Math.random() * templates.length)];
  }
}
