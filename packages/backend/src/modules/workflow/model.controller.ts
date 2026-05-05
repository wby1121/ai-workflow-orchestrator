import { Controller, Get } from '@nestjs/common';

@Controller('models')
export class ModelController {
  @Get()
  list() {
    return {
      success: true,
      data: [
        {
          modelId: 'flux-1.1-pro',
          modelVersion: '1.1',
          provider: 'black-forest-labs',
          modelType: 'image',
          capabilities: {
            maxResolution: { width: 1440, height: 1440 },
            supportedAspectRatios: ['1:1', '16:9', '9:16'],
            estimatedCostPerImage: 0.04,
            supportsIPAdapter: false,
            supportsControlNet: false,
            averageGenerationTimeMs: 8000,
          },
        },
        {
          modelId: 'sdxl-comfyui',
          modelVersion: '1.0',
          provider: 'stability-ai',
          modelType: 'image',
          capabilities: {
            maxResolution: { width: 2048, height: 2048 },
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3'],
            estimatedCostPerImage: 0.01,
            supportsIPAdapter: true,
            supportsControlNet: true,
            averageGenerationTimeMs: 5000,
          },
        },
        {
          modelId: 'runway-gen3',
          modelVersion: 'gen3-alpha',
          provider: 'runway',
          modelType: 'video',
          capabilities: {
            maxResolution: { width: 1280, height: 720 },
            supportedAspectRatios: ['16:9'],
            estimatedCostPerImage: 0.05,
            maxDuration: 10,
            supportsImageToVideo: true,
            averageGenerationTimeMs: 60000,
          },
        },
      ],
    };
  }
}
