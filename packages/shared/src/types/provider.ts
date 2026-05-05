/**
 * Model provider interface types for the CineFlow generation engine.
 *
 * These types define the contract between CineFlow and external AI model
 * providers (OpenAI, Stability AI, RunwayML, etc.). The abstraction layer
 * normalises provider-specific payloads into a unified shape so upstream
 * consumers (workflow nodes, the orchestration engine) do not depend on any
 * single provider's API format.
 *
 * @packageDocumentation
 * @module provider
 */

// ─── Reference Image ──────────────────────────────────────────────────────────

/**
 * A reference image used for conditioning a generation.
 *
 * Reference images can serve many roles: character face identification, style
 * transfer, pose guidance, depth estimation, Canny edge conditioning, or
 * generic visual context. Each role influences how the model interprets the
 * reference.
 *
 * @public
 */
export interface ReferenceImage {
  /** Publicly accessible URL of the reference image */
  url: string;
  /** Optional content hash for deduplication and caching */
  contentHash?: string;
  /** The role this reference image plays in generation conditioning */
  type: ReferenceImageType;
  /**
   * Influence weight (0.0 - 1.0).
   * Higher values bias the output more strongly toward this reference.
   * Defaults to 1.0.
   */
  weight?: number;
  /**
   * Spatial region (as fraction of image dimensions) to which the reference
   * should be applied. Useful for compositing or inpainting workflows.
   */
  region?: {
    /** Normalised x-coordinate of the top-left corner (0.0 - 1.0) */
    x: number;
    /** Normalised y-coordinate of the top-left corner (0.0 - 1.0) */
    y: number;
    /** Normalised width (0.0 - 1.0) */
    width: number;
    /** Normalised height (0.0 - 1.0) */
    height: number;
  };
  /** Execution priority hint for the provider adapter */
  priority?: 'low' | 'normal' | 'high';
}

/**
 * The semantic role of a reference image.
 *
 * @public
 */
export type ReferenceImageType =
  | 'face'      // Character face identification
  | 'style'     // Artistic style transfer
  | 'pose'      // Pose / skeleton conditioning
  | 'depth'     // Depth map estimation
  | 'canny'     // Canny edge detection
  | 'general';  // General-purpose visual reference

// ─── Consistency Params ───────────────────────────────────────────────────────

/**
 * Parameters that control cross-frame / cross-shot consistency.
 *
 * Consistency is achieved through a combination of IP-Adapter embeddings,
 * ControlNet conditioning, and style embeddings. These parameters allow
 * fine-grained control over how rigidly the outputs adhere to reference
 * material.
 *
 * @public
 */
export interface ConsistencyParams {
  /** High-level consistency strategy */
  strategy: ConsistencyStrategy;
  /** IP-Adapter configuration */
  ipAdapter?: {
    /** IP-Adapter model name or path */
    model: string;
    /** Influence weight (0.0 - 1.0) */
    weight: number;
    /** Whether to use the Plus variant for stronger conditioning */
    plus?: boolean;
  };
  /** ControlNet configuration */
  controlNet?: {
    /** ControlNet model name or path */
    model: string;
    /** Conditioning strength (0.0 - 1.0) */
    strength: number;
    /** Control mode: balance between prompt and conditioning */
    controlMode?: 'balanced' | 'prompt' | 'control';
  };
  /** Style embedding configuration */
  style?: {
    /** Reference style embedding vector (base64-encoded) */
    embedding: string;
    /** Style influence weight (0.0 - 1.0) */
    weight: number;
  };
  /** Policy for resolving conflicting consistency signals */
  conflictPolicy?: 'prefer-newer' | 'prefer-older' | 'average' | 'fail';
  /**
   * Seed strategy to ensure reproducible outputs when consistency is active.
   * - `fixed`: use the same seed across all frames
   * - `incremental`: increment seed per frame
   * - `random`: random seed per frame
   */
  seedStrategy?: 'fixed' | 'incremental' | 'random';
}

/**
 * High-level approach to enforcing consistency.
 *
 * @public
 */
export type ConsistencyStrategy =
  | 'ip-adapter'
  | 'controlnet'
  | 'style-embedding'
  | 'face-id'
  | 'none';

// ─── Unified Image Input ──────────────────────────────────────────────────────

/**
 * Unified input payload for image generation nodes.
 *
 * This structure is provider-agnostic -- the provider adapter maps it to the
 * specific API format of the target model (Stability AI, OpenAI DALL-E,
 * Midjourney, etc.).
 *
 * @public
 */
export interface UnifiedImageInput {
  /** Text prompt describing the desired image */
  prompt: string;
  /** Optional negative prompt to exclude concepts */
  negativePrompt?: string;
  /** Output image width (pixels) */
  width: number;
  /** Output image height (pixels) */
  height: number;
  /** Number of inference steps */
  steps?: number;
  /** Classifier-free guidance scale (typically 1.0-20.0) */
  guidanceScale?: number;
  /** Optional seed for reproducible generation */
  seed?: number;
  /** Batch size (number of images to generate in one call) */
  batchSize?: number;
  /**
   * Reference images for conditioning.
   * Different providers support different reference types; the adapter
   * selects the subset it can handle.
   */
  references?: ReferenceImage[];
  /** Cross-frame / cross-shot consistency parameters */
  consistency?: ConsistencyParams;
  /**
   * Provider-specific extensions.
   * Use this for advanced parameters that are not part of the unified schema.
   */
  extensions?: Record<string, unknown>;
}

// ─── Unified Video Input ──────────────────────────────────────────────────────

/**
 * Unified input payload for video generation nodes.
 *
 * Video generation typically operates on a sequence of input frames and
 * produces a contiguous clip. Like {@link UnifiedImageInput}, this type is
 * provider-agnostic.
 *
 * @public
 */
export interface UnifiedVideoInput {
  /** Text prompt describing the desired video */
  prompt: string;
  /** Optional negative prompt */
  negativePrompt?: string;
  /** Output frame width (pixels) */
  width: number;
  /** Output frame height (pixels) */
  height: number;
  /** Target frame rate */
  fps: number;
  /** Number of frames to generate */
  frameCount: number;
  /** Number of inference steps per frame */
  steps?: number;
  /** Optional seed for reproducibility */
  seed?: number;
  /**
   * URL(s) of input frames for image-to-video generation.
   * The first frame is typically used as the keyframe.
   */
  inputFrames?: string[];
  /** Reference images for style/character conditioning */
  references?: ReferenceImage[];
  /** Cross-frame / cross-shot consistency */
  consistency?: ConsistencyParams;
  /** Provider-specific extensions */
  extensions?: Record<string, unknown>;
}

// ─── Generation Output ────────────────────────────────────────────────────────

/**
 * Unified output structure returned by the generation engine.
 *
 * The output normalises provider-specific responses into a standard shape that
 * the orchestration layer can persist, cache, and pass to downstream nodes.
 *
 * @public
 */
export interface GenerationOutput {
  /** Generated asset URLs or references */
  assets: GeneratedAsset[];
  /** Identifier of the model that produced this output */
  modelId: string;
  /** Specific model version / checkpoint used */
  modelVersion?: string;
  /** Seed used (may differ from the requested seed if overridden) */
  seed?: number;
  /** Wall-clock generation time in milliseconds */
  generationTimeMs?: number;
  /** Estimated cost in USD */
  costUsd?: number;
  /**
   * Quality / aesthetic score (0.0 - 1.0) if the provider returns one or
   * if a scoring model was applied as a post-processing step.
   */
  score?: number;
  /** Whether this result was served from cache */
  cached?: boolean;
  /** Provider-specific metadata */
  metadata?: Record<string, unknown>;
}

/**
 * A single asset produced by a generation call.
 *
 * @public
 */
export interface GeneratedAsset {
  /** Publicly accessible URL of the generated asset */
  url: string;
  /** MIME type (e.g. `image/png`, `video/mp4`) */
  mimeType?: string;
  /** File size in bytes */
  sizeBytes?: number;
  /** Optional index for multi-output generations */
  index?: number;
  /** Seed that produced this specific asset */
  seed?: number;
}

// ─── Model Capabilities ───────────────────────────────────────────────────────

/**
 * Describes the capabilities advertised by a model provider.
 *
 * The orchestration layer uses this to match workflow nodes to compatible
 * providers and to validate node configurations before execution.
 *
 * @public
 */
export interface ModelCapabilities {
  /** Provider identifier (e.g. `"stability-ai"`, `"openai"`) */
  provider: string;
  /** Model identifier (e.g. `"stable-diffusion-xl"`, `"dall-e-3"`) */
  model: string;
  /** Whether this model supports text-to-image generation */
  textToImage: boolean;
  /** Whether this model supports image-to-image generation */
  imageToImage: boolean;
  /** Whether this model supports inpainting */
  inpainting: boolean;
  /** Whether this model supports video generation */
  videoGeneration: boolean;
  /** Whether this model supports image-to-video generation */
  imageToVideo: boolean;
  /** Supported reference image types */
  supportedReferenceTypes: ReferenceImageType[];
  /** Supported output image resolutions (width x height strings, e.g. `"1024x1024"`) */
  supportedResolutions: string[];
  /** Maximum batch size supported */
  maxBatchSize: number;
  /**
   * Whether the model supports user-supplied seeds for deterministic
   * generation.
   */
  supportsSeed: boolean;
  /** Additional capabilities flags */
  extensions?: Record<string, boolean>;
}

// ─── Provider Error ───────────────────────────────────────────────────────────

/**
 * Machine-readable error codes returned by model providers.
 *
 * @public
 */
export enum ProviderErrorCode {
  /** Request was malformed or missing required fields */
  INVALID_REQUEST = 'INVALID_REQUEST',
  /** Authentication failed (invalid or expired API key) */
  AUTHENTICATION_FAILED = 'AUTHENTICATION_FAILED',
  /** Account quota exceeded */
  RATE_LIMIT_EXCEEDED = 'RATE_LIMIT_EXCEEDED',
  /** Requested model is temporarily unavailable */
  MODEL_UNAVAILABLE = 'MODEL_UNAVAILABLE',
  /** Input violated the provider's content policy */
  CONTENT_MODERATION = 'CONTENT_MODERATION',
  /** Request timed out (server-side) */
  TIMEOUT = 'TIMEOUT',
  /** Internal provider error */
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  /** Unknown or unclassified error */
  UNKNOWN = 'UNKNOWN',
}

/**
 * Structured error thrown or returned when a provider call fails.
 *
 * @public
 */
export class ProviderError extends Error {
  /** Machine-readable error code */
  public readonly code: ProviderErrorCode;
  /** Raw error payload from the provider */
  public readonly raw?: unknown;
  /** Suggested retry delay in milliseconds, if known */
  public readonly retryAfterMs?: number;

  public constructor(params: {
    code: ProviderErrorCode;
    message: string;
    raw?: unknown;
    retryAfterMs?: number;
  }) {
    super(params.message);
    this.name = 'ProviderError';
    this.code = params.code;
    this.raw = params.raw;
    this.retryAfterMs = params.retryAfterMs;

    // Restore prototype chain for `instanceof` checks
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
