'use client';
// Παράθυρα (επιβεβαίωση, αναφορές, μηνύματα) πάντα μπροστά στην οθόνη: μπαίνουν κατευθείαν στο <body>,
// ώστε κανένα κουτί της σελίδας να μην τα «κρύβει» ή να τα μετακινεί.
import { createPortal } from 'react-dom';
export default function Portal({ children }: { children: React.ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
