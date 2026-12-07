export type ContributionLevel = 0 | 1 | 2 | 3 | 4;

export type Matrix = ContributionLevel[][];

export type ProcessingMode = 'auto' | 'bicolor' | 'grayscale';

export type AppTheme = 'light' | 'dark';

export type ViewMode = 'profile' | 'editor';

export type SourceTab = 'text' | 'presets' | 'image';

export type StepStatus = 'pending' | 'running' | 'success' | 'error';

export type YearPatternConfig =
  | { type: 'rolling'; matrix: Matrix }
  | { type: 'calendar'; matrix: Matrix };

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
  id?: number;
  login: string;
  name: string;
  email?: string;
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
  years?: number[];
  dayCounts?: number[];
}

export type ArtworkSource =
  | { kind: 'text'; text: string; spacing: number }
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
  | { kind: 'demo' }
  | { kind: 'idle'; targetYear: number }
  | { kind: 'editing'; year: number };

export type AuthState =
  | { kind: 'signed-out' }
  | { kind: 'signed-in'; token: string; user: UserProfile; starredSourceRepo: boolean };

export type AppInstallState =
  | { kind: 'unknown' }
  | { kind: 'not-installed' }
  | {
      kind: 'installed';
      installationId?: number;
      repositorySelection?: 'all' | 'selected';
      htmlUrl?: string;
      permissions?: Record<string, string>;
    };
