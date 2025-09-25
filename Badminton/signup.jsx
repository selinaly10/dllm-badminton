// Badminton Signup App — Single-file React component (JSX)
// Default export: <BadmintonSignupApp />
// Uses Firebase Firestore as a simple backend.
// IMPORTANT: This is a starter app for a small club. For strong concurrency guarantees
// (no race conditions when many people try to sign up at once) move the allocation logic
// to a server-side function (Cloud Function) or use a Firestore transaction on a counter document.

/*
SETUP INSTRUCTIONS (summary)
1) Create a Firebase project at https://console.firebase.google.com/
2) Enable Firestore (in Native mode).
3) Create a Web app and copy the firebaseConfig below.
4) Optionally set Firestore security rules to allow authenticated reads/writes or a simple rule for testing.

FIRESTORE SCHEMA (used by this starter app)
- sessions (collection)
  - wednesday (doc)
     - capacity: number
     - displayName: string
  - friday (doc)
  - sunday (doc)

- sessions/{sessionId}/signups (subcollection)
  - auto-id (doc)
     - name: string
     - plusOnes: number
     - timestamp: serverTimestamp
     - status: 'confirmed' | 'waitlist'
     - uid: optional string (if you add auth)

Note: This client-side code attempts to keep signups fair by using timestamps and checking counts, but
it can still have race conditions under heavy simultaneous signups. For production, use a server-side
allocation function or Firestore transactions.
*/

import React, { useEffect, useState } from 'react';
import {
  initializeApp
} from 'firebase/app';
import {
  getFirestore,
  doc,
  collection,
  addDoc,
  query,
  where,
  orderBy,
  onSnapshot,
  getDocs,
  serverTimestamp
} from 'firebase/firestore';

// ---- Paste your Firebase config here ----
const firebaseConfig = {
  apiKey: "AIzaSyDDTtdfy5P6N2DwAeIRvJ6eibVIU9LJW-c",
  authDomain: "dllm-badminton-signup.firebaseapp.com",
  projectId: "dllm-badminton-signup",
  storageBucket: "dllm-badminton-signup.firebasestorage.app",
  messagingSenderId: "638542665285",
  appId: "1:638542665285:web:bb3e0e076b02544225f52c",
  measurementId: "G-CTT9PCRHLM"
};
// -----------------------------------------

// initialize firebase (guarded so reloading in dev doesn't re-init)
let app;
try {
  app = initializeApp(firebaseConfig);
} catch (e) {
  // ignore if already initialized in some dev setups
}
const db = getFirestore(app);

export default function BadmintonSignupApp() {
  const [sessions, setSessions] = useState({});
  const [selectedSession, setSelectedSession] = useState('wednesday');
  const [name, setName] = useState('');
  const [plusOnes, setPlusOnes] = useState(0);
  const [signups, setSignups] = useState([]);
  const [waitlist, setWaitlist] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  // default session docs - the app expects these to exist. If not, create them via the UI below.
  const defaultSessions = {
    wednesday: { displayName: 'Wednesday', capacity: 20 },
    friday: { displayName: 'Friday', capacity: 20 },
    sunday: { displayName: 'Sunday', capacity: 20 }
  };

  useEffect(() => {
    // Ensure session docs exist locally and subscribe to their signups
    // In production you'd seed these docs in Firestore console or an admin script.
    setSessions(defaultSessions);
  }, []);

  useEffect(() => {
    if (!selectedSession) return;

    const signupsRef = collection(db, 'sessions', selectedSession, 'signups');
    const qConfirmed = query(signupsRef, where('status', '==', 'confirmed'), orderBy('timestamp'));
    const qWaitlist = query(signupsRef, where('status', '==', 'waitlist'), orderBy('timestamp'));

    const unsubConfirmed = onSnapshot(qConfirmed, (snap) => {
      const arr = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setSignups(arr);
    });

    const unsubWait = onSnapshot(qWaitlist, (snap) => {
      const arr = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setWaitlist(arr);
    });

    return () => {
      unsubConfirmed();
      unsubWait();
    };
  }, [selectedSession]);

  async function handleJoin(e) {
    e.preventDefault();
    setMessage('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setMessage('Please enter a name.');
      return;
    }
    if (plusOnes < 0 || plusOnes > 2) {
      setMessage('Please choose 0–2 plus ones.');
      return;
    }

    setLoading(true);
    try {
      // 1) read confirmed count
      const signupsRef = collection(db, 'sessions', selectedSession, 'signups');
      const qConfirmed = query(signupsRef, where('status', '==', 'confirmed'));
      const confirmedSnap = await getDocs(qConfirmed);
      const confirmedCount = confirmedSnap.size;

      const capacity = (sessions[selectedSession] && sessions[selectedSession].capacity) || 20;

      const willBeConfirmed = (confirmedCount + 1 + plusOnes) <= capacity;
      const status = willBeConfirmed ? 'confirmed' : 'waitlist';

      // 2) create signup doc
      await addDoc(signupsRef, {
        name: trimmedName,
        plusOnes: plusOnes,
        timestamp: serverTimestamp(),
        status: status
      });

      if (status === 'confirmed') {
        setMessage('You are confirmed for the session — see you there!');
      } else {
        // compute waitlist position (best-effort)
        const qWait = query(signupsRef, where('status', '==', 'waitlist'));
        const waitSnap = await getDocs(qWait);
        setMessage(`Session full — you've been put on the waitlist (position ${waitSnap.size}).`);
      }

      setName('');
      setPlusOnes(0);
    } catch (err) {
      console.error(err);
      setMessage('Error signing up — check console and your Firestore rules/config.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCancel(signupId, status) {
    // simple cancellation: mark doc as cancelled (or delete). Also promote top waitlist into confirmed if present.
    // For simplicity this UI will delete the doc and promote if needed.
    try {
      const signupRef = doc(db, 'sessions', selectedSession, 'signups', signupId);
      // delete
      await signupRef.delete();

      // promotion logic: if there is a waitlist and confirmed capacity freed, promote the first waitlist member
      // NOTE: this is a best-effort approach and can race — for production use server-side atomic logic.
      const signupsRef = collection(db, 'sessions', selectedSession, 'signups');
      const qConfirmed = query(signupsRef, where('status', '==', 'confirmed'));
      const confirmedSnap = await getDocs(qConfirmed);
      const confirmedCount = confirmedSnap.size;
      const capacity = (sessions[selectedSession] && sessions[selectedSession].capacity) || 20;
      if (confirmedCount < capacity) {
        const qWait = query(signupsRef, where('status', '==', 'waitlist'), orderBy('timestamp'));
        const waitSnap = await getDocs(qWait);
        if (!waitSnap.empty) {
          const firstWaitDoc = waitSnap.docs[0];
          const firstRef = doc(db, 'sessions', selectedSession, 'signups', firstWaitDoc.id);
          await firstRef.update({ status: 'confirmed' });
        }
      }

      setMessage('Cancelled. If someone from the waitlist could be promoted, they will be.');
    } catch (err) {
      console.error(err);
      setMessage('Error cancelling — check console.');
    }
  }

  // helper to create session doc in Firestore if it doesn't exist (seed)
  async function seedSession(sessionId) {
    try {
      const sessionDocRef = doc(db, 'sessions', sessionId);
      await sessionDocRef.set({
        displayName: defaultSessions[sessionId].displayName,
        capacity: defaultSessions[sessionId].capacity
      }, { merge: true });
      setMessage(`Seeded ${sessionId} session doc.`);
    } catch (err) {
      console.error(err);
      setMessage('Error seeding session doc.');
    }
  }

  return (
    <div className="max-w-3xl mx-auto p-6">
      <h1 className="text-2xl font-bold mb-4">Badminton Signup</h1>

      <div className="mb-4 flex gap-2">
        {Object.keys(defaultSessions).map(sid => (
          <button
            key={sid}
            onClick={() => setSelectedSession(sid)}
            className={`px-3 py-1 rounded ${selectedSession === sid ? 'bg-sky-600 text-white' : 'bg-slate-100'}`}>
            {defaultSessions[sid].displayName}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form onSubmit={handleJoin} className="space-y-3 p-4 border rounded">
          <h2 className="font-semibold">Sign up for {defaultSessions[selectedSession].displayName}</h2>

          <label className="block">
            <div className="text-sm">Your name</div>
            <input value={name} onChange={e => setName(e.target.value)} className="w-full p-2 border rounded" />
          </label>

          <label className="block">
            <div className="text-sm">Plus ones (0–2)</div>
            <input type="number" min={0} max={2} value={plusOnes} onChange={e => setPlusOnes(Number(e.target.value))} className="w-24 p-2 border rounded" />
          </label>

          <div className="flex gap-2">
            <button disabled={loading} className="px-4 py-2 bg-green-600 text-white rounded">Join</button>
            <button type="button" onClick={() => seedSession(selectedSession)} className="px-4 py-2 bg-gray-200 rounded">Seed session (admin)</button>
          </div>

          {message && <div className="mt-2 text-sm text-slate-700">{message}</div>}
        </form>

        <div className="p-4 border rounded">
          <h3 className="font-semibold">Confirmed ({signups.reduce((acc, s) => acc + 1 + (s.plusOnes || 0), 0)} / {defaultSessions[selectedSession].capacity})</h3>
          <ul className="mt-2 space-y-2">
            {signups.map(s => (
              <li key={s.id} className="flex justify-between items-center">
                <div>
                  <div className="font-medium">{s.name} {s.plusOnes ? `(+${s.plusOnes})` : ''}</div>
                  <div className="text-xs text-slate-500">{s.status}</div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => handleCancel(s.id, s.status)} className="px-2 py-1 text-sm bg-red-100 rounded">Cancel</button>
                </div>
              </li>
            ))}
            {signups.length === 0 && <li className="text-sm text-slate-500">No confirmed signups yet.</li>}
          </ul>

          <h3 className="mt-4 font-semibold">Waitlist ({waitlist.length})</h3>
          <ul className="mt-2 space-y-2">
            {waitlist.map((w, i) => (
              <li key={w.id} className="flex justify-between items-center">
                <div>
                  <div className="font-medium">{i + 1}. {w.name} {w.plusOnes ? `(+${w.plusOnes})` : ''}</div>
                  <div className="text-xs text-slate-500">waitlist</div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => handleCancel(w.id, w.status)} className="px-2 py-1 text-sm bg-red-100 rounded">Remove</button>
                </div>
              </li>
            ))}
            {waitlist.length === 0 && <li className="text-sm text-slate-500">No waitlist.</li>}
          </ul>
        </div>
      </div>

      <div className="mt-6 text-sm text-slate-600">
        <p><strong>Notes:</strong> This starter app uses client-side logic to compute confirmations and waitlists based on timestamps.
        If many users press Join simultaneously there may be race conditions — consider using a server-side
        Cloud Function to atomically allocate confirmed spots to avoid duplicate overbookings.</p>

        <p className="mt-2">Want me to adapt this to: (a) use Supabase, (b) include user authentication, or (c) provide a version
        that runs without Firebase (server-only)? Tell me which and I'll adjust the code in the canvas.</p>
      </div>
    </div>
  );
}
