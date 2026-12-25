import { IsISO8601, IsOptional, IsString, IsUrl, Length, MaxLength } from 'class-validator';

export class UpsertDocumentDto {
  @IsString() @Length(1, 500) title: string;
  @IsUrl({ require_tld: false, protocols: ['http', 'https'], require_protocol: true }) url: string;
  @IsString() @MaxLength(2_000_000) markdown: string;
  @IsOptional() @IsISO8601() sourceUpdatedAt?: string;
}
