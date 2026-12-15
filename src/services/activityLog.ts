import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { StaffRoleType } from '../types/npl';

interface LogParams {
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
}

export async function recordActivityLog(params: LogParams): Promise<void> {
  const normalizedEmail = params.actorEmail.trim().toLowerCase();
  const colRef = collection(db, 'activityLogs');
  const logDocRef = doc(colRef);
  const path = `activityLogs/${logDocRef.id}`;

  try {
    await setDoc(logDocRef, {
      actorEmail: normalizedEmail.slice(0, 128),
      actorName: (params.actorName.trim() || 'Staff').slice(0, 80),
      actorRole: params.actorRole,
      action: params.action.trim().slice(0, 64),
      entityType: params.entityType.trim().slice(0, 40),
      entityId: params.entityId.trim().slice(0, 128),
      summary: params.summary.trim().slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
