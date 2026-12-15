import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { PhotoDoc } from '../types/npl';

const photoMemoryCache = new Map<string, string>();

export function getCachedPhoto(photoId?: string): string | null {
  if (!photoId) return null;
  return photoMemoryCache.get(photoId) || null;
}

export async function fetchPhotoDataUrl(photoId?: string): Promise<string | null> {
  if (!photoId) return null;
  const cached = photoMemoryCache.get(photoId);
  if (cached) return cached;

  const path = `photos/${photoId}`;
  try {
    const snap = await getDoc(doc(db, 'photos', photoId));
    if (!snap.exists()) return null;
    const data = snap.data() as PhotoDoc;
    photoMemoryCache.set(photoId, data.dataUrl);
    return data.dataUrl;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCompressedPhoto(input: {
  photoId: string;
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/webp' | 'image/png';
  entityType: 'player' | 'team' | 'season';
  entityId: string;
  seasonId?: string;
}): Promise<string> {
  if (input.dataUrl.length > 139000) {
    throw new Error('ছবির সাইজ ১০০ KB-এর বেশি। দয়া করে আবার ক্রপ করুন।');
  }

  const path = `photos/${input.photoId}`;
  try {
    const ownerUid = auth.currentUser?.uid;
    await setDoc(doc(db, 'photos', input.photoId), {
      dataUrl: input.dataUrl,
      mimeType: input.mimeType,
      entityType: input.entityType,
      entityId: input.entityId,
      ...(input.seasonId?.trim() ? { seasonId: input.seasonId.trim().slice(0, 128) } : {}),
      ...(ownerUid ? { ownerUid } : {}),
      updatedAt: serverTimestamp(),
    });
    photoMemoryCache.set(input.photoId, input.dataUrl);
    return input.photoId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
