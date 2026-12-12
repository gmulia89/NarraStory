import { clearDriveAccessToken, getDriveAccessToken } from '../firebase';
import {
  getBuiltinExpressionLabel,
  isBuiltinExpression,
  type BuiltinCharacterExpression,
  type VNProject,
} from '../types/vn';
import {
  convertGitHubToRawUrl,
  extractGoogleDriveFileId,
  normalizeAudioUrl,
  normalizeImageUrl,
} from '../utils/imageUrl';
import { extractYouTubeVideoId } from '../utils/youtube';
import {
  optimizeImageForDrive,
  type ImageOptimizationResult,
} from '../utils/imageOptimizer';

export type DriveAssetCategory = 'karakter' | 'latar' | 'media' | 'sfx' | 'bgm' | 'voice';
export type DriveAssetKind = 'image' | 'audio';

export const DRIVE_ROOT_FOLDER_NAME = 'Narra Story Assets';

export const DRIVE_CATEGORY_META: Record<
  DriveAssetCategory,
  {
    folderName: string;
    label: string;
    kind: DriveAssetKind;
    accept: string;
    maxBytes: number;
  }
> = {
  karakter: {
    folderName: 'Karakter',
    label: 'Karakter',
    kind: 'image',
    accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
    maxBytes: 15 * 1024 * 1024,
  },
  latar: {
    folderName: 'Latar',
    label: 'Latar',
    kind: 'image',
    accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
    maxBytes: 20 * 1024 * 1024,
  },
  media: {
    folderName: 'Media',
    label: 'Media',
    kind: 'image',
    accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
    maxBytes: 20 * 1024 * 1024,
  },
  sfx: {
    folderName: 'SFX',
    label: 'SFX',
    kind: 'audio',
    accept: 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,audio/aac,.mp3,.wav,.ogg,.m4a',
    maxBytes: 15 * 1024 * 1024,
  },
  bgm: {
    folderName: 'BGM',
    label: 'BGM',
    kind: 'audio',
    accept: 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,audio/aac,.mp3,.wav,.ogg,.m4a',
    maxBytes: 30 * 1024 * 1024,
  },
  voice: {
    folderName: 'Voice',
    label: 'Voice Over',
    kind: 'audio',
    accept: 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,audio/aac,.mp3,.wav,.ogg,.m4a',
    maxBytes: 20 * 1024 * 1024,
  },
};

export const ALL_DRIVE_CATEGORIES: DriveAssetCategory[] = [
  'karakter',
  'latar',
  'media',
  'sfx',
  'bgm',
  'voice',
];

export const IMAGE_DRIVE_CATEGORIES: DriveAssetCategory[] = ['karakter', 'latar', 'media'];
export const AUDIO_DRIVE_CATEGORIES: DriveAssetCategory[] = ['voice', 'sfx', 'bgm'];

export interface DriveAssetOptimizationStats {
  originalBytes: number;
  optimizedBytes: number;
  wasOptimized: boolean;
  wasResized: boolean;
  hasTransparency: boolean;
}

export interface DriveAssetItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime: string;
  thumbnailLink?: string;
  category: DriveAssetCategory;
  kind: DriveAssetKind;
  canonicalUrl: string;
  optimization?: DriveAssetOptimizationStats;
}

export class DriveAuthError extends Error {
  constructor(message = 'Sesi Google Drive belum aktif atau sudah kedaluwarsa. Sambungkan ulang Google Drive.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

interface DriveFileRecord {
  id: string;
  name: string;
  mimeType?: string;
  size?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
  appProperties?: Record<string, string>;
}

interface NovelFolderCacheEntry {
  novelFolderId: string;
  novelFolderName: string;
  subfolders: Partial<Record<DriveAssetCategory, string>>;
}

let cachedRootFolderId: string | null = null;
const novelFolderCache = new Map<string, NovelFolderCacheEntry>();

export function clearDriveFolderCache(): void {
  cachedRootFolderId = null;
  novelFolderCache.clear();
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function sanitizeFolderName(raw: string, fallback: string): string {
  const cleaned = (raw || '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 80) || fallback;
}

export function getNovelDriveKey(project: VNProject): string {
  return (project.publishedNovelId || project.id || 'novel-default').trim();
}

export function buildCanonicalDriveAssetUrl(fileId: string, kind: DriveAssetKind): string {
  if (kind === 'image') {
    return `https://lh3.googleusercontent.com/d/${fileId}`;
  }
  return `https://docs.google.com/uc?export=download&id=${fileId}`;
}

function requireDriveToken(): string {
  const token = getDriveAccessToken();
  if (!token) {
    throw new DriveAuthError();
  }
  return token;
}

async function driveFetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = requireDriveToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, {
    ...init,
    headers,
  });

  if (response.status === 401) {
    clearDriveAccessToken();
    clearDriveFolderCache();
    throw new DriveAuthError(
      'Sesi Google Drive Anda telah berakhir. Klik "Hubungkan Google Drive" untuk melanjutkan.',
    );
  }

  if (!response.ok) {
    let detail = `Google Drive mengembalikan status ${response.status}.`;
    try {
      const errJson = (await response.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        detail = errJson.error.message;
      }
    } catch {
      // Ignore parse errors
    }
    throw new Error(detail);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return (await response.json()) as T;
}

async function findFolder(query: string): Promise<DriveFileRecord | null> {
  const params = new URLSearchParams({
    q: query,
    fields: 'files(id,name,appProperties)',
    spaces: 'drive',
    pageSize: '10',
  });
  const data = await driveFetchJson<{ files?: DriveFileRecord[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
  );
  return data.files?.[0] ?? null;
}

async function createFolder(
  name: string,
  parentId: string | null,
  appProperties: Record<string, string>,
): Promise<DriveFileRecord> {
  const metadata: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
    appProperties,
  };
  if (parentId) {
    metadata.parents = [parentId];
  }

  return driveFetchJson<DriveFileRecord>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,appProperties',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(metadata),
    },
  );
}

async function ensureRootAssetsFolder(): Promise<string> {
  if (cachedRootFolderId) return cachedRootFolderId;

  const byProp = await findFolder(
    `mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='narraRoot' and value='true' }`,
  );
  if (byProp?.id) {
    cachedRootFolderId = byProp.id;
    return byProp.id;
  }

  const escapedName = escapeDriveQueryValue(DRIVE_ROOT_FOLDER_NAME);
  const byName = await findFolder(
    `mimeType='application/vnd.google-apps.folder' and trashed=false and name='${escapedName}' and 'root' in parents`,
  );
  if (byName?.id) {
    cachedRootFolderId = byName.id;
    return byName.id;
  }

  const created = await createFolder(DRIVE_ROOT_FOLDER_NAME, null, {
    narraRoot: 'true',
  });
  cachedRootFolderId = created.id;
  return created.id;
}

async function ensureNovelFolder(project: VNProject): Promise<NovelFolderCacheEntry> {
  const novelKey = getNovelDriveKey(project);
  const desiredTitle = sanitizeFolderName(project.title, 'Novel Tanpa Judul');
  const cached = novelFolderCache.get(novelKey);
  if (cached) {
    return cached;
  }

  const rootId = await ensureRootAssetsFolder();
  const escapedRoot = escapeDriveQueryValue(rootId);

  // Match by stable novel key (publishedNovelId or project.id)
  let folder = await findFolder(
    `mimeType='application/vnd.google-apps.folder' and trashed=false and '${escapedRoot}' in parents and appProperties has { key='narraNovelId' and value='${escapeDriveQueryValue(novelKey)}' }`,
  );

  // Fallback match by local project.id if novel was later published with a new publishedNovelId
  if (!folder && project.publishedNovelId && project.id && project.id !== novelKey) {
    folder = await findFolder(
      `mimeType='application/vnd.google-apps.folder' and trashed=false and '${escapedRoot}' in parents and appProperties has { key='narraNovelId' and value='${escapeDriveQueryValue(project.id)}' }`,
    );
  }

  // Fallback match by exact folder name inside root
  if (!folder) {
    folder = await findFolder(
      `mimeType='application/vnd.google-apps.folder' and trashed=false and '${escapedRoot}' in parents and name='${escapeDriveQueryValue(desiredTitle)}'`,
    );
  }

  if (!folder) {
    folder = await createFolder(desiredTitle, rootId, {
      narraNovelId: novelKey,
    });
  } else if (folder.name !== desiredTitle) {
    // Keep folder title aligned when user renames the novel
    try {
      await driveFetchJson(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folder.id)}?fields=id,name`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: desiredTitle,
            appProperties: { narraNovelId: novelKey },
          }),
        },
      );
      folder.name = desiredTitle;
    } catch {
      // Non-fatal if rename fails
    }
  }

  const entry: NovelFolderCacheEntry = {
    novelFolderId: folder.id,
    novelFolderName: folder.name,
    subfolders: {},
  };
  novelFolderCache.set(novelKey, entry);
  return entry;
}

export async function ensureNovelCategoryFolder(
  project: VNProject,
  category: DriveAssetCategory,
): Promise<string> {
  const entry = await ensureNovelFolder(project);
  const existingId = entry.subfolders[category];
  if (existingId) return existingId;

  const meta = DRIVE_CATEGORY_META[category];
  const escapedParent = escapeDriveQueryValue(entry.novelFolderId);

  let subfolder = await findFolder(
    `mimeType='application/vnd.google-apps.folder' and trashed=false and '${escapedParent}' in parents and appProperties has { key='narraCategory' and value='${category}' }`,
  );

  if (!subfolder) {
    subfolder = await findFolder(
      `mimeType='application/vnd.google-apps.folder' and trashed=false and '${escapedParent}' in parents and name='${escapeDriveQueryValue(meta.folderName)}'`,
    );
  }

  if (!subfolder) {
    subfolder = await createFolder(meta.folderName, entry.novelFolderId, {
      narraNovelId: getNovelDriveKey(project),
      narraCategory: category,
    });
  }

  entry.subfolders[category] = subfolder.id;
  return subfolder.id;
}

async function setPublicAnyoneReaderPermission(fileId: string): Promise<void> {
  await driveFetchJson(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    },
  );
}

function normalizeRecordToAsset(
  record: DriveFileRecord,
  category: DriveAssetCategory,
): DriveAssetItem {
  const kind = DRIVE_CATEGORY_META[category].kind;
  return {
    id: record.id,
    name: record.name,
    mimeType: record.mimeType || (kind === 'image' ? 'image/png' : 'audio/mpeg'),
    size: Number.parseInt(record.size || '0', 10) || 0,
    modifiedTime: record.modifiedTime || new Date().toISOString(),
    thumbnailLink: record.thumbnailLink,
    category,
    kind,
    canonicalUrl: buildCanonicalDriveAssetUrl(record.id, kind),
  };
}

export async function uploadAssetToDrive(options: {
  project: VNProject;
  category: DriveAssetCategory;
  file: Blob;
  fileName: string;
  skipOptimization?: boolean;
  onStageChange?: (stage: 'optimizing' | 'uploading') => void;
}): Promise<DriveAssetItem> {
  const { project, category, skipOptimization, onStageChange } = options;
  const meta = DRIVE_CATEGORY_META[category];

  if (options.file.size <= 0) {
    throw new Error('File kosong dan tidak dapat diunggah.');
  }

  let file = options.file;
  let fileName = options.fileName;
  let optStats: DriveAssetOptimizationStats | undefined;

  // Automatically optimize & compress images to WebP (preserving PNG transparency) before uploading
  if (meta.kind === 'image' && !skipOptimization) {
    onStageChange?.('optimizing');
    const maxDimension = category === 'karakter' ? 1200 : 1600;
    const optimized: ImageOptimizationResult = await optimizeImageForDrive(file, fileName, {
      maxDimension,
    });
    file = optimized.blob;
    fileName = optimized.fileName;
    optStats = {
      originalBytes: optimized.originalBytes,
      optimizedBytes: optimized.optimizedBytes,
      wasOptimized: optimized.wasOptimized,
      wasResized: optimized.wasResized,
      hasTransparency: optimized.hasTransparency,
    };
  }

  if (file.size > meta.maxBytes) {
    const maxMb = Math.round(meta.maxBytes / (1024 * 1024));
    throw new Error(`Ukuran file terlalu besar. Maksimal ${maxMb} MB untuk kategori ${meta.label}.`);
  }

  onStageChange?.('uploading');
  const folderId = await ensureNovelCategoryFolder(project, category);
  const safeName = sanitizeFolderName(fileName, `${category}-${Date.now()}`);
  const mimeType = file.type || (meta.kind === 'image' ? 'image/png' : 'audio/mpeg');
  const metadata = {
    name: safeName,
    parents: [folderId],
    mimeType,
    appProperties: {
      narraManaged: 'true',
      narraNovelId: getNovelDriveKey(project),
      narraCategory: category,
    },
  };

  const token = requireDriveToken();
  let uploaded: DriveFileRecord | null = null;

  // Use resumable upload for files > 4.5MB; multipart for smaller files
  if (file.size > 4.5 * 1024 * 1024) {
    const initResp = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,modifiedTime,thumbnailLink,appProperties',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mimeType,
          'X-Upload-Content-Length': String(file.size),
        },
        body: JSON.stringify(metadata),
      },
    );

    if (initResp.status === 401) {
      clearDriveAccessToken();
      clearDriveFolderCache();
      throw new DriveAuthError();
    }

    if (!initResp.ok) {
      let detail = `Gagal menginisiasi unggah ke Google Drive (status ${initResp.status}).`;
      try {
        const err = (await initResp.json()) as { error?: { message?: string } };
        if (err?.error?.message) detail = err.error.message;
      } catch {
        // Ignore parse error
      }
      throw new Error(detail);
    }

    const uploadUrl = initResp.headers.get('Location');
    if (!uploadUrl) {
      throw new Error('Google Drive tidak mengembalikan tautan sesi unggah resumable.');
    }

    const putResp = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': mimeType,
      },
      body: file,
    });

    if (putResp.status === 401) {
      clearDriveAccessToken();
      clearDriveFolderCache();
      throw new DriveAuthError();
    }
    if (!putResp.ok) {
      throw new Error(`Gagal mengunggah file ke Google Drive (status ${putResp.status}).`);
    }
    uploaded = (await putResp.json()) as DriveFileRecord;
  }

  if (!uploaded) {
    const boundary = `narra_drive_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const preamble = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
    const epilogue = `\r\n--${boundary}--`;
    const body = new Blob([preamble, file, epilogue], {
      type: `multipart/related; boundary=${boundary}`,
    });

    const uploadResp = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,thumbnailLink,appProperties',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
    );

    if (uploadResp.status === 401) {
      clearDriveAccessToken();
      clearDriveFolderCache();
      throw new DriveAuthError();
    }
    if (!uploadResp.ok) {
      let detail = `Gagal mengunggah file ke Google Drive (status ${uploadResp.status}).`;
      try {
        const err = (await uploadResp.json()) as { error?: { message?: string } };
        if (err?.error?.message) detail = err.error.message;
      } catch {
        // Ignore
      }
      throw new Error(detail);
    }
    uploaded = (await uploadResp.json()) as DriveFileRecord;
  }

  if (!uploaded?.id) {
    throw new Error('Google Drive tidak mengembalikan ID file setelah unggah.');
  }

  // Automatically grant "Anyone with the link" viewer permission so readers can view/play freely
  await setPublicAnyoneReaderPermission(uploaded.id);

  const asset = normalizeRecordToAsset(uploaded, category);
  if (optStats) {
    asset.optimization = optStats;
  }
  return asset;
}

export async function listNovelDriveAssets(options: {
  project: VNProject;
  category: DriveAssetCategory;
  searchQuery?: string;
}): Promise<DriveAssetItem[]> {
  const { project, category, searchQuery } = options;
  const folderId = await ensureNovelCategoryFolder(project, category);
  const escapedParent = escapeDriveQueryValue(folderId);

  let q = `'${escapedParent}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
  const trimmedSearch = (searchQuery ?? '').trim();
  if (trimmedSearch) {
    q += ` and name contains '${escapeDriveQueryValue(trimmedSearch)}'`;
  }

  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,size,modifiedTime,thumbnailLink,appProperties)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
    spaces: 'drive',
  });

  const data = await driveFetchJson<{ files?: DriveFileRecord[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
  );

  return (data.files ?? []).map((record) => normalizeRecordToAsset(record, category));
}

export async function listAllManagedDriveFileIdsInNovel(project: VNProject): Promise<Set<string>> {
  const ids = new Set<string>();
  const results = await Promise.all(
    ALL_DRIVE_CATEGORIES.map((category) => listNovelDriveAssets({ project, category })),
  );
  for (const list of results) {
    for (const item of list) {
      ids.add(item.id);
    }
  }
  return ids;
}

export type ExternalAssetSourceType = 'github' | 'gdrive_legacy';

export interface ExternalSyncCandidate {
  key: string;
  rawUrl: string;
  normalizedUrl: string;
  category: DriveAssetCategory;
  kind: DriveAssetKind;
  sourceType: ExternalAssetSourceType;
  suggestedFileName: string;
  usages: string[];
}

function classifyExternalAssetUrl(
  rawUrl: string,
  kind: DriveAssetKind,
  managedFileIds: Set<string>,
): { sourceType: ExternalAssetSourceType; normalizedUrl: string } | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;

  // Skip local/built-in assets, data URLs, and YouTube links
  if (trimmed.startsWith('/') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return null;
  }
  if (extractYouTubeVideoId(trimmed)) {
    return null;
  }

  const gh = convertGitHubToRawUrl(trimmed);
  if (gh.isGitHub) {
    return { sourceType: 'github', normalizedUrl: gh.url };
  }

  const gdriveId = extractGoogleDriveFileId(trimmed);
  if (gdriveId) {
    // Already residing inside this novel's managed 5-subfolder structure -> skip!
    if (managedFileIds.has(gdriveId)) {
      return null;
    }
    const normalized =
      kind === 'image' ? normalizeImageUrl(trimmed).url : normalizeAudioUrl(trimmed).url;
    return { sourceType: 'gdrive_legacy', normalizedUrl: normalized };
  }

  return null;
}

function inferSuggestedFileName(
  url: string,
  fallbackBase: string,
  kind: DriveAssetKind,
): string {
  const cleanedPath = url.split('?')[0].split('#')[0];
  const lastSeg = cleanedPath.split('/').filter(Boolean).pop() ?? '';
  if (lastSeg && !['uc', 'view', 'download'].includes(lastSeg.toLowerCase())) {
    try {
      const decoded = decodeURIComponent(lastSeg);
      if (/\.[a-z0-9]{2,5}$/i.test(decoded)) {
        return sanitizeFolderName(decoded, fallbackBase);
      }
    } catch {
      // Ignore decode error
    }
  }
  const safeBase = sanitizeFolderName(fallbackBase, kind === 'image' ? 'asset' : 'audio');
  return kind === 'image' ? `${safeBase}.png` : `${safeBase}.mp3`;
}

export function scanExternalAssetsForSync(
  project: VNProject,
  managedFileIds: Set<string>,
): ExternalSyncCandidate[] {
  const map = new Map<string, ExternalSyncCandidate>();

  const register = (
    rawUrl: string | undefined,
    category: DriveAssetCategory,
    usageLabel: string,
    fallbackName: string,
  ) => {
    const trimmed = (rawUrl ?? '').trim();
    if (!trimmed) return;
    const kind = DRIVE_CATEGORY_META[category].kind;
    const classified = classifyExternalAssetUrl(trimmed, kind, managedFileIds);
    if (!classified) return;

    const key = `${category}::${classified.normalizedUrl}`;
    const existing = map.get(key);
    if (existing) {
      if (!existing.usages.includes(usageLabel)) {
        existing.usages.push(usageLabel);
      }
      return;
    }

    map.set(key, {
      key,
      rawUrl: trimmed,
      normalizedUrl: classified.normalizedUrl,
      category,
      kind,
      sourceType: classified.sourceType,
      suggestedFileName: inferSuggestedFileName(classified.normalizedUrl, fallbackName, kind),
      usages: [usageLabel],
    });
  };

  // 1. Characters & expressions -> Karakter
  for (const char of project.characters) {
    const normalLabel = getBuiltinExpressionLabel(char, 'normal');
    register(
      char.imageUrl,
      'karakter',
      `Karakter: ${char.name} (${normalLabel})`,
      `${char.name}-${normalLabel}`,
    );
    if (char.expressionImages) {
      for (const [expr, url] of Object.entries(char.expressionImages)) {
        const exprLabel = isBuiltinExpression(expr)
          ? getBuiltinExpressionLabel(char, expr)
          : expr;
        register(
          url,
          'karakter',
          `Karakter: ${char.name} (${exprLabel})`,
          `${char.name}-${exprLabel}`,
        );
      }
    }
    if (char.customExpressions) {
      for (const ce of char.customExpressions) {
        register(
          ce.imageUrl,
          'karakter',
          `Karakter: ${char.name} (${ce.label})`,
          `${char.name}-${ce.label}`,
        );
      }
    }
  }

  // 2. Backgrounds -> Latar
  for (const bg of project.backgrounds) {
    register(bg.imageUrl, 'latar', `Latar: ${bg.name}`, bg.name);
  }

  // 3. Scenes: BGM, custom per-dialogue backgrounds, featured images (non-YouTube), custom SFX
  project.scenes.forEach((scene, sIdx) => {
    const sceneLabel = scene.title || `Babak ${sIdx + 1}`;
    register(scene.musicUrl, 'bgm', `BGM · ${sceneLabel}`, `bgm-${sceneLabel}`);

    scene.lines.forEach((line, lIdx) => {
      const lineLabel = `${sceneLabel} · Dialog #${lIdx + 1}`;
      register(
        line.customBackgroundUrl,
        'latar',
        `Latar Dialog · ${lineLabel}`,
        `latar-dialog-${sIdx + 1}-${lIdx + 1}`,
      );
      if (line.featuredImageUrl && !extractYouTubeVideoId(line.featuredImageUrl)) {
        register(
          line.featuredImageUrl,
          'media',
          `Foto Sisipan · ${lineLabel}`,
          `media-${sIdx + 1}-${lIdx + 1}`,
        );
      }
      register(
        line.customSfxUrl,
        'sfx',
        `SFX Kustom · ${lineLabel}`,
        `sfx-${sIdx + 1}-${lIdx + 1}`,
      );
      register(
        line.voiceUrl,
        'voice',
        `Voice Over · ${lineLabel}`,
        `voice-${sIdx + 1}-${lIdx + 1}`,
      );
    });
  });

  return Array.from(map.values());
}

function extensionFromMime(mimeType: string, kind: DriveAssetKind): string {
  const cleaned = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (cleaned === 'image/jpeg') return '.jpg';
  if (cleaned === 'image/png') return '.png';
  if (cleaned === 'image/webp') return '.webp';
  if (cleaned === 'image/gif') return '.gif';
  if (cleaned === 'image/avif') return '.avif';
  if (cleaned === 'audio/mpeg') return '.mp3';
  if (cleaned === 'audio/wav' || cleaned === 'audio/x-wav') return '.wav';
  if (cleaned === 'audio/ogg') return '.ogg';
  if (cleaned === 'audio/mp4') return '.m4a';
  if (cleaned === 'audio/webm') return '.webm';
  return kind === 'image' ? '.png' : '.mp3';
}

function ensureFilenameExtension(name: string, mimeType: string, kind: DriveAssetKind): string {
  const ext = extensionFromMime(mimeType, kind);
  if (/\.[a-z0-9]{2,5}$/i.test(name)) {
    return name;
  }
  return `${name}${ext}`;
}

async function downloadExternalAssetBlob(
  candidate: ExternalSyncCandidate,
): Promise<{ blob: Blob; fileName: string }> {
  const proxyUrl = `/api/fetch-external-asset?url=${encodeURIComponent(candidate.normalizedUrl)}&kind=${candidate.kind}`;
  const resp = await fetch(proxyUrl, { cache: 'no-store' });

  if (!resp.ok) {
    let errMsg = `Gagal mengunduh file sumber (status ${resp.status}).`;
    try {
      const json = (await resp.json()) as { error?: string };
      if (json?.error) errMsg = json.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(errMsg);
  }

  const blob = await resp.blob();
  const headerName = resp.headers.get('X-Asset-Filename');
  const mimeType = blob.type || resp.headers.get('Content-Type') || '';
  const baseName = headerName ? decodeURIComponent(headerName) : candidate.suggestedFileName;
  const finalName = ensureFilenameExtension(baseName, mimeType, candidate.kind);

  return { blob, fileName: finalName };
}

export function applySyncedUrlReplacements(
  project: VNProject,
  replacementsByCategory: Map<string, string>,
): VNProject {
  const replaceIfMatched = (
    rawUrl: string | undefined,
    category: DriveAssetCategory,
  ): string | undefined => {
    if (!rawUrl?.trim()) return rawUrl;
    const kind = DRIVE_CATEGORY_META[category].kind;
    const normalized =
      kind === 'image' ? normalizeImageUrl(rawUrl).url : normalizeAudioUrl(rawUrl).url;
    const key = `${category}::${normalized}`;
    return replacementsByCategory.get(key) ?? rawUrl;
  };

  return {
    ...project,
    updatedAt: new Date().toISOString(),
    characters: project.characters.map((char) => {
      const nextExprs: Partial<Record<BuiltinCharacterExpression, string>> | undefined =
        char.expressionImages
          ? Object.fromEntries(
              Object.entries(char.expressionImages).map(([expr, url]) => [
                expr,
                replaceIfMatched(url, 'karakter') ?? url ?? '',
              ]),
            )
          : undefined;
      const nextCustomExprs = char.customExpressions
        ? char.customExpressions.map((ce) => ({
            ...ce,
            imageUrl: replaceIfMatched(ce.imageUrl, 'karakter') ?? ce.imageUrl,
          }))
        : undefined;
      return {
        ...char,
        imageUrl: replaceIfMatched(char.imageUrl, 'karakter') ?? char.imageUrl,
        expressionImages: nextExprs,
        customExpressions: nextCustomExprs,
      };
    }),
    backgrounds: project.backgrounds.map((bg) => ({
      ...bg,
      imageUrl: replaceIfMatched(bg.imageUrl, 'latar') ?? bg.imageUrl,
    })),
    scenes: project.scenes.map((scene) => ({
      ...scene,
      musicUrl: replaceIfMatched(scene.musicUrl, 'bgm'),
      lines: scene.lines.map((line) => ({
        ...line,
        customBackgroundUrl: replaceIfMatched(line.customBackgroundUrl, 'latar'),
        featuredImageUrl:
          line.featuredImageUrl && !extractYouTubeVideoId(line.featuredImageUrl)
            ? replaceIfMatched(line.featuredImageUrl, 'media')
            : line.featuredImageUrl,
        customSfxUrl: replaceIfMatched(line.customSfxUrl, 'sfx'),
        voiceUrl: replaceIfMatched(line.voiceUrl, 'voice'),
      })),
    })),
  };
}

export interface SyncItemProgress {
  key: string;
  status: 'pending' | 'downloading' | 'optimizing' | 'uploading' | 'done' | 'error';
  error?: string;
  newUrl?: string;
  optimization?: DriveAssetOptimizationStats;
}

export async function syncExternalAssetsToDrive(options: {
  project: VNProject;
  candidates: ExternalSyncCandidate[];
  onProgress?: (update: SyncItemProgress) => void;
}): Promise<{
  updatedProject: VNProject;
  succeededCount: number;
  failedCount: number;
  totalOriginalImageBytes: number;
  totalOptimizedImageBytes: number;
  optimizedImageCount: number;
}> {
  const { project, candidates, onProgress } = options;
  const replacements = new Map<string, string>();
  let succeededCount = 0;
  let failedCount = 0;
  let totalOriginalImageBytes = 0;
  let totalOptimizedImageBytes = 0;
  let optimizedImageCount = 0;

  for (const candidate of candidates) {
    try {
      onProgress?.({ key: candidate.key, status: 'downloading' });
      const { blob, fileName } = await downloadExternalAssetBlob(candidate);

      const uploaded = await uploadAssetToDrive({
        project,
        category: candidate.category,
        file: blob,
        fileName,
        onStageChange: (stage) => {
          onProgress?.({ key: candidate.key, status: stage });
        },
      });

      if (uploaded.optimization) {
        totalOriginalImageBytes += uploaded.optimization.originalBytes;
        totalOptimizedImageBytes += uploaded.optimization.optimizedBytes;
        if (uploaded.optimization.wasOptimized) {
          optimizedImageCount += 1;
        }
      }

      replacements.set(candidate.key, uploaded.canonicalUrl);
      succeededCount += 1;
      onProgress?.({
        key: candidate.key,
        status: 'done',
        newUrl: uploaded.canonicalUrl,
        optimization: uploaded.optimization,
      });
    } catch (err) {
      if (err instanceof DriveAuthError) {
        throw err;
      }
      failedCount += 1;
      onProgress?.({
        key: candidate.key,
        status: 'error',
        error: err instanceof Error ? err.message : 'Gagal menyinkronkan aset.',
      });
    }
  }

  const updatedProject =
    replacements.size > 0
      ? applySyncedUrlReplacements(project, replacements)
      : project;

  return {
    updatedProject,
    succeededCount,
    failedCount,
    totalOriginalImageBytes,
    totalOptimizedImageBytes,
    optimizedImageCount,
  };
}
