export type ContributionLevel = 0 | 1 | 2 | 3 | 4;

export type Matrix = ContributionLevel[][];

export type ProcessingMode = 'auto' | 'bicolor' | 'grayscale';

export type AppTheme = 'light' | 'dark';

export type ViewMode = 'profile' | 'editor';

export type SourceTab = 'text' | 'presets' | 'image';

export type StepStatus = 'pending' | 'running' | 'success' | 'error';

export type Result<T, E = string> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type YearPatternConfig =
  | { readonly type: 'rolling'; readonly matrix: Matrix }
  | { readonly type: 'calendar'; readonly matrix: Matrix };

export interface ArtConfig {
  authorName: string;
  authorEmail: string;
  mode: 'bicolor' | 'grayscale';
  matrix: Matrix;
  years?: number[];
  patterns?: Record<string, YearPatternConfig>;
  flattenBackground?: boolean;
  updatedAt: string;
}

export interface UserProfile {
  login: string;
  name: string;
  avatar_url: string;
  noreply_email: string;
}

export interface RepoDetails {
  name: string;
  owner: string;
  html_url: string;
  default_branch: string;
}

export interface UserContributionData {
  totalContributions: number;
  matrix: Matrix;
  years: number[];
  dayCounts: number[];
}

export type ArtworkSource =
  | { kind: 'text'; text: string; spacing: 1 | 2 }
  | { kind: 'preset'; presetId: string }
  | {
      kind: 'image';
      image: HTMLImageElement;
      thumbUrl: string;
      filename: string;
      dims: string;
      mode: ProcessingMode;
      threshold: number;
      manualThreshold: boolean;
      invert: boolean;
    }
  | { kind: 'custom' };

export interface YearArtwork {
  year: number;
  name: string;
  matrix: Matrix;
  mode: ProcessingMode;
  source: ArtworkSource;
}

export interface DeployableArtwork {
  matrix: Matrix;
  mode: ProcessingMode;
}

export type SelectionState =
  | { readonly kind: 'demo' }
  | { readonly kind: 'idle'; readonly targetYear: number }
  | { readonly kind: 'editing'; readonly year: number };

export type AuthState =
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'signed-in'; readonly token: string; readonly user: UserProfile; readonly starredSourceRepo: boolean };

export type AppInstallState =
  | { readonly kind: 'unknown' }
  | { readonly kind: 'not-installed' }
  | {
      readonly kind: 'installed';
      readonly installationId: number | null;
      readonly repositorySelection: 'all' | 'selected' | null;
      readonly htmlUrl: string | null;
      readonly permissions: Record<string, string>;
    };
