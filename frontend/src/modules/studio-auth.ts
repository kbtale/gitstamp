import type { StepStatus } from '../types';
import { clearAuth, initiatePkceLogin } from './auth-pkce';
import { showConfirmDialog } from './confirm-dialog';
import {
  buildDeployArtPayload,
  deployArtworkToGithub,
  getAppInstallUrl,
  getMissingAppPermissions,
  isAppInstallationError,
  unstampArtworkFromGithub
} from './deploy-controller';
import {
  checkAppInstallation,
  checkRepoStarred,
  fetchExistingArt,
  fetchUserContributions,
  starRepo
} from './github-api';
import { errorMessage } from './matrix-utils';
import { el, type StudioDom } from './studio-dom';
import {
  activeArtwork,
  activePreviewYear,
  computeAvailableYears,
  loadArtConfigIntoMap,
  revokeArtworkThumb,
  saveStudioDraft,
  sortedStampedYears,
  type StudioState
} from './studio-state';
import { showToast } from './toast';
import {
  DEFAULT_ART_REPO_NAME,
  isSafeHttpsUrl,
  sanitizeRepoName,
  SOURCE_REPO_NAME,
  SOURCE_REPO_OWNER,
  SOURCE_REPO_URL
} from './validation';

export interface AuthHooks {
  onStateChanged: () => void;
  onArtworkLoaded: (year: number) => Promise<void>;
  onOpenDeploy: () => void;
}

interface AuthCtx {
  dom: StudioDom;
  state: StudioState;
  hooks: AuthHooks;
}

const redirectUri = (): string => window.location.origin + window.location.pathname;
const repoName = (dom: StudioDom): string => dom.repoNameInput.value.trim() || DEFAULT_ART_REPO_NAME;

function openExternalTab(url: string): void {
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (!opened) window.location.href = url;
}

function setStepUi(dom: StudioDom, step: 'repo' | 'files' | 'dispatch', status: StepStatus, text?: string): void {
  const map = { repo: dom.stepRepo, files: dom.stepFiles, dispatch: dom.stepDispatch } as const;
  const stepEl = map[step];
  stepEl.className = `step-item step-${status}`;
  const icon = stepEl.querySelector('.step-icon');
  const label = stepEl.querySelector('.step-label');
  const glyphs: Record<StepStatus, string> = { pending: '○', running: '◐', success: '✓', error: '✕' };
  if (icon) icon.textContent = glyphs[status];
  if (label && text) label.textContent = text;
}

function activeRunningStep(dom: StudioDom): 'repo' | 'files' | 'dispatch' {
  if (dom.stepRepo.className.includes('running')) return 'repo';
  if (dom.stepFiles.className.includes('running')) return 'files';
  return 'dispatch';
}

function updateTargetRepoLink(ctx: AuthCtx): void {
  const name = repoName(ctx.dom);
  const login = ctx.state.auth.kind === 'signed-in' ? ctx.state.auth.user.login : null;
  const url = `https://github.com/${login ?? ':username'}/${name}`;
  ctx.dom.targetRepoLink.href = url;
  ctx.dom.targetRepoLink.textContent = url;
  ctx.dom.headerRepoPillText.textContent = login ? `${login}/${name}` : name;
}

function updateStarUi(ctx: AuthCtx): void {
  const signedIn = ctx.state.auth.kind === 'signed-in';
  const starred = ctx.state.auth.kind === 'signed-in' && ctx.state.auth.starredSourceRepo;
  ctx.dom.btnStarRepoLoggedIn.hidden = !signedIn;
  ctx.dom.btnStarRepoLoggedIn.classList.toggle('is-starred', starred);
  ctx.dom.btnStarRepoLabel.textContent = starred ? 'Starred' : 'Star repo';
  ctx.dom.btnStarRepoLoggedIn.title = starred ? 'Starred kbtale/gitstamp on GitHub' : 'Star kbtale/gitstamp on GitHub';
  ctx.dom.deployStarOptInRow.hidden = starred;
  if (starred) ctx.dom.optInStarRepo.checked = false;
}

function appActionUrl(state: StudioState): string {
  return state.install.kind === 'installed' && state.install.htmlUrl && isSafeHttpsUrl(state.install.htmlUrl)
    ? state.install.htmlUrl
    : getAppInstallUrl(state.appSlug);
}

function updateAppInstallBanner(ctx: AuthCtx): void {
  const { dom, state } = ctx;
  if (state.auth.kind !== 'signed-in' || state.install.kind === 'unknown') {
    dom.appInstallBanner.hidden = true;
    return;
  }
  const login = state.auth.user.login;
  if (state.install.kind === 'not-installed') {
    dom.appInstallTitle.textContent = 'GitHub App setup required';
    dom.appInstallMessage.textContent = `Install the GitStamp GitHub App on @${login} so it can create and update your art repository.`;
    dom.btnInstallGithubApp.textContent = 'Install GitHub App';
    dom.appInstallBanner.hidden = false;
    return;
  }
  const missing = getMissingAppPermissions(state.install.permissions);
  if (missing.length > 0) {
    dom.appInstallTitle.textContent = 'GitHub App permissions needed';
    dom.appInstallMessage.textContent = `Enable ${missing.join(', ')} on the GitStamp GitHub App, accept the permission update on GitHub, then sign out and sign back in.`;
    dom.btnInstallGithubApp.textContent = 'Manage GitHub App';
    dom.appInstallBanner.hidden = false;
    return;
  }
  dom.appInstallBanner.hidden = true;
}

async function refreshAppInstallation(ctx: AuthCtx, announce: boolean = false): Promise<void> {
  const { state } = ctx;
  if (state.auth.kind !== 'signed-in') {
    state.install = { kind: 'unknown' };
    updateAppInstallBanner(ctx);
    return;
  }
  if (state.checkingInstall) return;
  state.checkingInstall = true;
  const wasUninstalled = state.install.kind === 'not-installed';
  try {
    state.install = await checkAppInstallation(state.auth.token, state.auth.user.login);
    updateAppInstallBanner(ctx);
    if (announce && wasUninstalled && state.install.kind === 'installed') {
      showToast('GitStamp GitHub App detected. Ready to deploy.', 'success', 3500);
    }
  } finally {
    state.checkingInstall = false;
  }
}

async function loadUserContributions(ctx: AuthCtx, year: number = activePreviewYear(ctx.state)): Promise<void> {
  const { state, hooks } = ctx;
  if (state.auth.kind !== 'signed-in' || state.contributionsCache.has(year)) {
    hooks.onStateChanged();
    return;
  }
  const data = await fetchUserContributions(state.auth.token, year === state.currentYear ? undefined : year);
  if (!data) return;
  if (data.years.length > 0) {
    state.availableYears = computeAvailableYears(state, data.years);
  }
  state.contributionsCache.set(year, data);
  hooks.onStateChanged();
}

function setRepoConnectionUi(dom: StudioDom, label: string, connected: boolean): void {
  dom.repoStatusBadge.textContent = label;
  dom.repoStatusBadge.classList.toggle('is-connected', connected);
  dom.btnOpenDeployPill.classList.toggle('is-connected', connected);
}

async function checkExistingUserRepo(ctx: AuthCtx): Promise<void> {
  const { dom, state, hooks } = ctx;
  if (state.auth.kind !== 'signed-in') return;
  const cleanName = sanitizeRepoName(repoName(dom));
  if (!cleanName.ok) return;
  try {
    const existing = await fetchExistingArt(state.auth.token, state.auth.user.login, cleanName.value);
    if (!existing) {
      setRepoConnectionUi(dom, 'New Repo', false);
      return;
    }
    setRepoConnectionUi(dom, 'Repo Connected', true);

    const loaded = loadArtConfigIntoMap(existing.config, state.currentYear);
    if (existing.config.flattenBackground !== undefined) {
      state.flattenBackground = existing.config.flattenBackground;
      dom.settingFlattenBackground.checked = state.flattenBackground;
    }
    if (loaded.size === 0) return;

    for (const old of state.artworks.values()) revokeArtworkThumb(old);
    state.artworks = loaded;
    state.availableYears = computeAvailableYears(state);
    await hooks.onArtworkLoaded(sortedStampedYears(state)[0] ?? state.currentYear);
    showToast(`Loaded artwork from @${state.auth.user.login}/${cleanName.value}`, 'success', 3000);
  } catch {
    setRepoConnectionUi(dom, 'Public Repo', false);
  }
}

async function promptInstallOrFixApp(ctx: AuthCtx, name: string): Promise<void> {
  const { state } = ctx;
  await refreshAppInstallation(ctx);
  const who = state.auth.kind === 'signed-in' ? `@${state.auth.user.login}` : 'your GitHub account';

  if (state.install.kind !== 'installed') {
    const ok = await showConfirmDialog({
      title: 'Install GitStamp GitHub App',
      message: `Install the GitStamp GitHub App on ${who} so it can create and update ${name}. It opens in a new tab and this studio will detect it when you return.`,
      confirmLabel: 'Install in New Tab',
      cancelLabel: 'Not Now'
    });
    if (ok) {
      saveStudioDraft(state, name);
      openExternalTab(getAppInstallUrl(state.appSlug));
    }
    return;
  }

  const missing = getMissingAppPermissions(state.install.permissions);
  if (missing.length > 0 || state.install.repositorySelection === 'selected') {
    const ok = await showConfirmDialog({
      title: missing.length > 0 ? 'Update GitHub App Permissions' : 'Grant Repository Access',
      message:
        missing.length > 0
          ? `The GitStamp GitHub App on ${who} is missing: ${missing.join(', ')}. Update permissions on GitHub, then sign out and sign back in.`
          : `The GitStamp GitHub App on ${who} is limited to selected repositories. Switch to All repositories or add ${name}, then click Deploy again.`,
      confirmLabel: 'Open App Settings',
      cancelLabel: 'Cancel'
    });
    if (ok) openExternalTab(appActionUrl(state));
    return;
  }

  const reauth = await showConfirmDialog({
    title: 'Refresh GitHub Authorization',
    message: `GitHub rejected access to ${name}. Re-sign in to refresh your permissions token.`,
    confirmLabel: 'Re-sign In with GitHub',
    cancelLabel: 'Cancel'
  });
  if (reauth) {
    saveStudioDraft(state, name);
    await initiatePkceLogin({ clientId: state.clientId, redirectUri: redirectUri() });
  }
}

async function refreshStarredStatus(ctx: AuthCtx): Promise<void> {
  if (ctx.state.auth.kind !== 'signed-in') {
    updateStarUi(ctx);
    return;
  }
  const starred = await checkRepoStarred(ctx.state.auth.token, SOURCE_REPO_OWNER, SOURCE_REPO_NAME);
  if (ctx.state.auth.kind === 'signed-in') {
    ctx.state.auth = { ...ctx.state.auth, starredSourceRepo: starred };
  }
  updateStarUi(ctx);
}

function signOut(ctx: AuthCtx): void {
  clearAuth();
  ctx.state.auth = { kind: 'signed-out' };
  ctx.state.install = { kind: 'unknown' };
  ctx.state.contributionsCache.clear();
  ctx.state.availableYears = computeAvailableYears(ctx.state);
  updateAuthDisplay(ctx);
}

function renderProfileBadge(ctx: AuthCtx, login: string, avatarUrl: string): HTMLElement {
  const avatar = isSafeHttpsUrl(avatarUrl)
    ? el('img', {
        className: 'user-avatar',
        attrs: { src: avatarUrl, alt: login, width: '22', height: '22' }
      })
    : null;

  const profileLink = el('a', {
    text: `@${login}`,
    attrs: {
      href: `https://github.com/${encodeURIComponent(login)}`,
      target: '_blank',
      rel: 'noopener noreferrer',
      style: 'color: inherit; font-weight: 600;'
    }
  });

  const logoutBtn = el('button', {
    className: 'btn btn-ghost btn-sm',
    text: 'Logout',
    attrs: { type: 'button', id: 'btn-logout' }
  });
  logoutBtn.addEventListener('click', () => signOut(ctx));

  return el('div', { className: 'user-profile-badge' }, [avatar, profileLink, logoutBtn]);
}

function updateAuthDisplay(ctx: AuthCtx): void {
  const { dom, state, hooks } = ctx;
  if (state.auth.kind === 'signed-in') {
    const { user } = state.auth;
    if (state.selection.kind === 'demo') {
      state.selection = { kind: 'idle', targetYear: state.currentYear };
    }
    dom.btnOpenAuth.style.display = 'none';
    dom.authStatusContainer.replaceChildren(renderProfileBadge(ctx, user.login, user.avatar_url));
    updateStarUi(ctx);
    updateTargetRepoLink(ctx);
    void refreshStarredStatus(ctx);
    void checkExistingUserRepo(ctx);
    void refreshAppInstallation(ctx);
    void loadUserContributions(ctx);
    hooks.onStateChanged();
    return;
  }

  dom.authStatusContainer.replaceChildren();
  dom.btnOpenAuth.style.display = 'inline-flex';
  setRepoConnectionUi(dom, 'Public Repo', false);
  updateStarUi(ctx);
  updateAppInstallBanner(ctx);
  updateTargetRepoLink(ctx);
  hooks.onStateChanged();
}

function requireValidRepoName(dom: StudioDom): string | null {
  const clean = sanitizeRepoName(repoName(dom));
  if (!clean.ok) {
    showToast(clean.error, 'error');
    return null;
  }
  return clean.value;
}

async function executeDeploy(ctx: AuthCtx, name: string, years: number[]): Promise<void> {
  const { dom, state } = ctx;
  if (state.auth.kind !== 'signed-in') return;
  const signedIn = state.auth;
  const artData = buildDeployArtPayload({
    user: signedIn.user,
    sortedYears: years,
    currentYear: state.currentYear,
    getArtworkForYear: (yr) => state.artworks.get(yr),
    fallbackMatrix: activeArtwork(state)?.matrix ?? [],
    flattenBackground: state.flattenBackground
  });
  const shouldStar = dom.optInStarRepo.checked && !signedIn.starredSourceRepo;
  await deployArtworkToGithub({
    token: signedIn.token,
    user: signedIn.user,
    repoName: name,
    artData,
    webAppUrl: window.location.href,
    starSourceRepo: shouldStar,
    callbacks: { onStep: (s, st, txt) => setStepUi(dom, s, st, txt) }
  });
  if (shouldStar) await refreshStarredStatus(ctx);
  await refreshAppInstallation(ctx);
  showToast(`Deployed to @${signedIn.user.login}/${name}. Render workflow running.`, 'success', 5500);
}

async function handleDeploy(ctx: AuthCtx): Promise<void> {
  const { dom, state } = ctx;
  const name = requireValidRepoName(dom);
  if (!name) return;

  if (state.auth.kind !== 'signed-in') {
    saveStudioDraft(state, name);
    await initiatePkceLogin({ clientId: state.clientId, redirectUri: redirectUri() });
    return;
  }
  if (state.install.kind === 'not-installed') {
    await refreshAppInstallation(ctx);
    if (state.install.kind === 'not-installed') {
      await promptInstallOrFixApp(ctx, name);
      return;
    }
  }
  const years = sortedStampedYears(state);
  if (years.length === 0) {
    showToast('Stamp at least one year before deploying.', 'error');
    return;
  }

  dom.deployStepsContainer.style.display = 'flex';
  dom.btnDeploy.disabled = true;
  dom.btnUnstamp.disabled = true;
  dom.btnDeploy.textContent = 'Deploying…';

  try {
    await executeDeploy(ctx, name, years);
  } catch (err: unknown) {
    const msg = errorMessage(err);
    const step = activeRunningStep(dom);
    const labels = { repo: '1. Repository', files: '2. File sync', dispatch: '3. Workflow dispatch' } as const;
    setStepUi(dom, step, 'error', `${labels[step]} failed: ${msg}`);
    if (isAppInstallationError(msg)) await promptInstallOrFixApp(ctx, name);
    else showToast(`Deployment failed: ${msg}`, 'error', 6000);
  } finally {
    dom.btnDeploy.disabled = sortedStampedYears(state).length === 0;
    dom.btnUnstamp.disabled = false;
    dom.btnDeploy.textContent = 'Deploy to My GitHub Profile';
  }
}

async function handleUnstamp(ctx: AuthCtx): Promise<void> {
  const { dom, state } = ctx;
  if (state.auth.kind !== 'signed-in') {
    showToast('Sign in with GitHub first to unstamp an art repository.', 'info');
    return;
  }
  const name = requireValidRepoName(dom);
  if (!name) return;

  const signedIn = state.auth;
  const ok = await showConfirmDialog({
    title: `Delete & Unstamp @${signedIn.user.login}/${name}?`,
    message:
      'This permanently deletes your dedicated GitStamp art repository (after verifying it contains art.json) so GitHub removes all stamped commits from your profile graph immediately. Your other repositories are never touched.',
    confirmLabel: 'Delete & Unstamp',
    cancelLabel: 'Cancel',
    danger: true
  });
  if (!ok) return;

  dom.deployStepsContainer.style.display = 'flex';
  dom.btnDeploy.disabled = true;
  dom.btnUnstamp.disabled = true;
  dom.btnUnstamp.textContent = 'Removing…';

  try {
    await unstampArtworkFromGithub({
      token: signedIn.token,
      user: signedIn.user,
      repoName: name,
      currentYear: state.currentYear,
      webAppUrl: window.location.href,
      callbacks: { onStep: (s, st, txt) => setStepUi(dom, s, st, txt) }
    });
    setRepoConnectionUi(dom, 'New Repo', false);
    state.contributionsCache.clear();
    await loadUserContributions(ctx, activePreviewYear(state));
    showToast(`Deleted @${signedIn.user.login}/${name}. Stamped commits removed from your graph.`, 'success', 5500);
  } catch (err: unknown) {
    const msg = errorMessage(err);
    const step = activeRunningStep(dom);
    const labels = { repo: '1. Verification', files: '2. Repository delete', dispatch: '3. Cleanup' } as const;
    setStepUi(dom, step, 'error', `${labels[step]} failed: ${msg}`);
    if (isAppInstallationError(msg)) await promptInstallOrFixApp(ctx, name);
    else showToast(`Unstamp failed: ${msg}`, 'error', 6000);
  } finally {
    dom.btnDeploy.disabled = sortedStampedYears(state).length === 0;
    dom.btnUnstamp.disabled = false;
    dom.btnUnstamp.textContent = 'Unstamp Art';
  }
}

async function handleStarClick(ctx: AuthCtx): Promise<void> {
  if (ctx.state.auth.kind !== 'signed-in' || ctx.state.auth.starredSourceRepo) {
    openExternalTab(SOURCE_REPO_URL);
    return;
  }
  ctx.dom.btnStarRepoLoggedIn.disabled = true;
  const starred = await starRepo(ctx.state.auth.token, SOURCE_REPO_OWNER, SOURCE_REPO_NAME);
  ctx.dom.btnStarRepoLoggedIn.disabled = false;
  if (starred && ctx.state.auth.kind === 'signed-in') {
    ctx.state.auth = { ...ctx.state.auth, starredSourceRepo: true };
    updateStarUi(ctx);
    showToast('Starred kbtale/gitstamp on GitHub. Thank you!', 'success', 3200);
    return;
  }
  openExternalTab(SOURCE_REPO_URL);
}

function needsInstallRefresh(state: StudioState): boolean {
  if (state.auth.kind !== 'signed-in') return false;
  if (state.install.kind !== 'installed') return true;
  return getMissingAppPermissions(state.install.permissions).length > 0;
}

export function createStudioAuthController(dom: StudioDom, state: StudioState, hooks: AuthHooks) {
  const ctx: AuthCtx = { dom, state, hooks };
  return {
    bindAuthEvents: () => {
      dom.repoNameInput.addEventListener('input', () => updateTargetRepoLink(ctx));
      dom.btnInstallGithubApp.addEventListener('click', () => {
        saveStudioDraft(state, repoName(dom));
        openExternalTab(appActionUrl(state));
      });
      dom.btnStarRepoLoggedIn.addEventListener('click', () => void handleStarClick(ctx));
      dom.btnOpenAuth.addEventListener('click', () => {
        saveStudioDraft(state, repoName(dom));
        void initiatePkceLogin({ clientId: state.clientId, redirectUri: redirectUri() });
      });
      dom.btnDeploy.addEventListener('click', () => void handleDeploy(ctx));
      dom.btnUnstamp.addEventListener('click', () => void handleUnstamp(ctx));
      window.addEventListener('focus', () => {
        if (needsInstallRefresh(state)) void refreshAppInstallation(ctx, true);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && needsInstallRefresh(state)) {
          void refreshAppInstallation(ctx, true);
        }
      });
      window.addEventListener('gitstamp:auth-expired', () => signOut(ctx));
    },
    loadUserContributions: (year?: number) => loadUserContributions(ctx, year),
    updateAuthDisplay: () => updateAuthDisplay(ctx),
    updateTargetRepoLink: () => updateTargetRepoLink(ctx),
    openDeployIfReady: () => {
      if (state.auth.kind !== 'signed-in') return;
      hooks.onOpenDeploy();
      showToast('GitStamp GitHub App connected. Ready to deploy.', 'success', 4500);
    }
  };
}
