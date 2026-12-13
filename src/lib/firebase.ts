import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  ProjectData,
  SoundLibraryAsset,
  TransitionLibraryAsset,
} from '../types/editor';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  const result = await signInWithPopup(auth, provider);
  await ensureUserProfile(result.user);
  return result.user;
}

export async function signOutCreator(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfile(user: User): Promise<void> {
  if (!user.uid) return;
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const displayName = (user.displayName || 'Creator').slice(0, 100);
    const email = (user.email || 'creator@local').slice(0, 200);
    const photoURL = (user.photoURL || '').slice(0, 500);

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

function buildCompactProjectSnapshot(project: ProjectData) {
  return {
    id: project.id,
    name: project.name.slice(0, 140),
    aspectRatio: project.aspectRatio,
    assets: project.assets.map((a) => ({
      ...a,
      waveformPeaks: [], // Strip heavy waveform arrays so Firestore docs stay compact
    })),
    clips: project.clips.slice(0, 500),
    originalClipsBackup: project.originalClipsBackup.slice(0, 500),
    overlayItems: (project.overlayItems ?? []).slice(0, 200),
    soundItems: (project.soundItems ?? []).slice(0, 200),
    transitionItems: (project.transitionItems ?? []).slice(0, 200),
    subtitles: project.subtitles.slice(0, 2000),
    subtitleStyle: project.subtitleStyle,
    silenceSettings: project.silenceSettings,
    speechAnalysis: project.speechAnalysis,
    recommendMode: project.recommendMode,
  };
}

export async function syncProjectToCloud(project: ProjectData): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;

  const docPath = `projects/${project.id}`;
  const ref = doc(db, 'projects', project.id);
  const durationSec = project.clips.reduce(
    (m, c) => Math.max(m, c.timelineStart + (c.sourceEnd - c.sourceStart)),
    0
  );

  const payload = {
    name: (project.name.trim() || 'Untitled Video').slice(0, 140),
    aspectRatio: project.aspectRatio,
    clipCount: Math.min(500, project.clips.length),
    subtitleCount: Math.min(2000, project.subtitles.length),
    durationSec: Math.max(0, Math.min(7200, Math.round(durationSec * 100) / 100)),
    snapshot: buildCompactProjectSnapshot(project),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: project.id,
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function listCloudProjects(): Promise<ProjectData[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const colPath = 'projects';
  try {
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as { snapshot?: ProjectData; name?: string; aspectRatio?: ProjectData['aspectRatio'] };
        if (!data.snapshot) return null;
        return {
          ...data.snapshot,
          detectedCuts: data.snapshot.detectedCuts ?? [],
          soundRecommendations: data.snapshot.soundRecommendations ?? [],
          transitionRecommendations: data.snapshot.transitionRecommendations ?? [],
          exports: data.snapshot.exports ?? [],
          createdAt: data.snapshot.createdAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as ProjectData;
      })
      .filter((x): x is ProjectData => x !== null);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function deleteCloudProject(projectId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docPath = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function syncSoundToCloud(sound: SoundLibraryAsset): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;
  const docPath = `soundAssets/${sound.id}`;
  const ref = doc(db, 'soundAssets', sound.id);

  try {
    const snap = await getDoc(ref);
    const tags = sound.tags.slice(0, 10).map((t) => String(t).slice(0, 40));
    if (!snap.exists()) {
      await setDoc(ref, {
        id: sound.id,
        ownerId: uid,
        name: sound.name.slice(0, 140),
        category: sound.category.slice(0, 60),
        mood: (sound.mood || 'Neutral').slice(0, 60),
        energy: sound.energy,
        duration: Math.max(0, Math.min(3600, sound.duration)),
        loudnessDb: Math.max(-100, Math.min(12, sound.loudnessDb)),
        useCase: (sound.useCase || '').slice(0, 300),
        tags,
        favorite: Boolean(sound.favorite),
        contentHash: (sound.contentHash || '').slice(0, 128),
        url: (sound.url || '').slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: sound.name.slice(0, 140),
        category: sound.category.slice(0, 60),
        mood: (sound.mood || 'Neutral').slice(0, 60),
        energy: sound.energy,
        useCase: (sound.useCase || '').slice(0, 300),
        tags,
        favorite: Boolean(sound.favorite),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteCloudSound(soundId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docPath = `soundAssets/${soundId}`;
  try {
    await deleteDoc(doc(db, 'soundAssets', soundId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function syncTransitionToCloud(tr: TransitionLibraryAsset): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;
  if (tr.kind === 'native') return; // Built-in presets don't need per-user duplication
  const docPath = `transitionAssets/${tr.id}`;
  const ref = doc(db, 'transitionAssets', tr.id);

  try {
    const snap = await getDoc(ref);
    const tags = tr.tags.slice(0, 10).map((t) => String(t).slice(0, 40));
    if (!snap.exists()) {
      await setDoc(ref, {
        id: tr.id,
        ownerId: uid,
        name: tr.name.slice(0, 140),
        kind: tr.kind,
        transitionType: tr.transitionType.slice(0, 60),
        motionDirection: (tr.motionDirection || '').slice(0, 60),
        visualStyle: (tr.visualStyle || '').slice(0, 300),
        bestUsage: (tr.bestUsage || '').slice(0, 300),
        duration: Math.max(0.05, Math.min(10, tr.duration)),
        tags,
        favorite: Boolean(tr.favorite),
        url: (tr.url || '').slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: tr.name.slice(0, 140),
        duration: Math.max(0.05, Math.min(10, tr.duration)),
        tags,
        favorite: Boolean(tr.favorite),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteCloudTransition(transitionId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docPath = `transitionAssets/${transitionId}`;
  try {
    await deleteDoc(doc(db, 'transitionAssets', transitionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
