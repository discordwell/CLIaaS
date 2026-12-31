/**
 * In-memory social conversation storage with global singleton pattern.
 * Stores conversations and messages for Facebook, Instagram, and Twitter channels.
 * Follows the same pattern as sms-store.ts.
 */

import { readJsonlFile, writeJsonlFile } from '../jsonl-store';

// ---- Types ----

export interface SocialMessage {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  body: string;
  externalMessageId?: string;
  timestamp: number;
}

export interface SocialConversation {
  id: string;
  platform: 'facebook' | 'instagram' | 'twitter';
  externalUserId: string;
  userName: string;
  status: 'active' | 'closed';
  messages: SocialMessage[];
  ticketId?: string;
  workspaceId?: string;
  createdAt: number;
  lastActivity: number;
}

// ---- JSONL persistence ----

const SOCIAL_CONVERSATIONS_FILE = 'social-conversations.jsonl';

function persistConversations(
  store: Map<string, SocialConversation>,
): void {
  writeJsonlFile(SOCIAL_CONVERSATIONS_FILE, Array.from(store.values()));
}

// ---- Global singleton storage ----

declare global {
  var __cliasSocialCons: Map<string, SocialConversation> | undefined;
  var __cliasSocialConsLoaded: boolean | undefined;
}

function getStore(): Map<string, SocialConversation> {
  if (!global.__cliasSocialCons) {
    global.__cliasSocialCons = new Map();
  }
  // Load persisted conversations on first access
  if (!global.__cliasSocialConsLoaded) {
    global.__cliasSocialConsLoaded = true;
    const saved = readJsonlFile<SocialConversation>(SOCIAL_CONVERSATIONS_FILE);
    if (saved.length > 0) {
      for (const conv of saved) {
        global.__cliasSocialCons.set(conv.id, conv);
      }
    }
  }
  return global.__cliasSocialCons;
}

// ---- Conversation operations ----

export function createConversation(
  platform: SocialConversation['platform'],
  externalUserId: string,
  userName?: string,
  workspaceId?: string,
): SocialConversation {
  const store = getStore();
  const conversation: SocialConversation = {
    id: crypto.randomUUID(),
    platform,
    externalUserId,
    userName: userName ?? externalUserId,
    status: 'active',
    messages: [],
    workspaceId,
    createdAt: Date.now(),
    lastActivity: Date.now(),
  };

  store.set(conversation.id, conversation);
  persistConversations(store);
  return conversation;
}

export function getConversation(id: string, workspaceId?: string): SocialConversation | undefined {
  const conv = getStore().get(id);
  if (!conv) return undefined;
  // If workspace filtering is requested, verify ownership
  if (workspaceId && conv.workspaceId && conv.workspaceId !== workspaceId) {
    return undefined;
  }
  return conv;
}

export function getAllConversations(workspaceId?: string): SocialConversation[] {
  const store = getStore();
  let conversations = Array.from(store.values());
  if (workspaceId) {
    conversations = conversations.filter(c => !c.workspaceId || c.workspaceId === workspaceId);
  }
  return conversations.sort(
    (a, b) => b.lastActivity - a.lastActivity,
  );
}

export function getByPlatform(
  platform: SocialConversation['platform'],
): SocialConversation[] {
  return getAllConversations().filter((c) => c.platform === platform);
}

export function findByExternalUser(
  platform: SocialConversation['platform'],
  externalUserId: string,
): SocialConversation | undefined {
  const store = getStore();
  for (const conv of store.values()) {
    if (
      conv.platform === platform &&
      conv.externalUserId === externalUserId &&
      conv.status === 'active'
    ) {
      return conv;
    }
  }
  return undefined;
}

export function addMessage(
  conversationId: string,
  direction: SocialMessage['direction'],
  body: string,
  externalMessageId?: string,
): SocialMessage | null {
  const store = getStore();
  const conversation = store.get(conversationId);
  if (!conversation) return null;

  const message: SocialMessage = {
    id: crypto.randomUUID(),
    conversationId,
    direction,
    body,
    externalMessageId,
    timestamp: Date.now(),
  };

  conversation.messages.push(message);
  conversation.lastActivity = Date.now();
  store.set(conversationId, conversation);
  persistConversations(store);
  return message;
}

export function closeConversation(id: string, workspaceId?: string): SocialConversation | null {
  const store = getStore();
  const conversation = store.get(id);
  if (!conversation) return null;
  // Verify workspace ownership before modifying
  if (workspaceId && conversation.workspaceId && conversation.workspaceId !== workspaceId) {
    return null;
  }

  conversation.status = 'closed';
  conversation.lastActivity = Date.now();
  store.set(id, conversation);
  persistConversations(store);
  return conversation;
}
