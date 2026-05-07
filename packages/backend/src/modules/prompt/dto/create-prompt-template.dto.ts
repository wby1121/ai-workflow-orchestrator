import {
  IsString,
  IsOptional,
  IsArray,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class PromptVariable {
  @IsString()
  name: string;

  @IsString()
  type: string;

  @IsString()
  label: string;
}

export class CreatePromptTemplateDto {
  @IsString()
  name: string;

  @IsString()
  template: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  negativeTemplate?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PromptVariable)
  variables?: PromptVariable[];

  @IsOptional()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsUUID()
  projectId?: string;

  /** @deprecated Populated server-side from the authenticated user context. */
  @IsOptional()
  createdBy?: string;
}

export class UpdatePromptTemplateDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  template?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  negativeTemplate?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PromptVariable)
  variables?: PromptVariable[];

  @IsOptional()
  @IsString({ each: true })
  tags?: string[];
}
