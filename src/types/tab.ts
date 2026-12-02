import type { Document } from "@/types/document";
import type { Highlight, MarginNote } from "@/types/annotations";

export type TabId = string;

export interface Tab {
  id: TabId;
  documentId: string | null;
  title: string;
  /** Where the document came from. Only file names get tidied into titles. */
  source: Document["source"];
  /** In memory only, so rows that read the same can be told apart. */
  filePath?: string | null;
  isDirty: boolean;
  order: number;
}

export interface TabCache {
  document: Document | null;
  content: string;
  filePath: string | null;
  /** Unsaved edits in `content`. A tab move must never drop them. */
  isDirty: boolean;
  highlights: Highlight[];
  marginNotes: MarginNote[];
  annotationsLoaded: boolean;
  scrollPosition: number;
  /** Queued but never opened: `content` is empty and the text loads from disk when the tab comes up. */
  unloaded?: boolean;
}

export interface PersistedTab {
  id: string;
  document_id: string;
  tab_order: number;
  is_active: boolean;
  created_at: number;
}
