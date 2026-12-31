/**
 * In-memory SMS/WhatsApp conversation storage with global singleton pattern.
 * Stores conversations and messages for the channels feature.
 * Follows the same pattern as lib/chat.ts.
 */

import { readJsonlFile, writeJsonlFile } from '../jsonl-store';

// ---- Types ----

export interface SmsMessage {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  body: string;
  sid?: string;
  timestamp: number;
}

export interface SmsConversation {
  id: string;
  phoneNumber: string;
  channel: 'sms' | 'whatsapp';
  customerName: string;
  status: 'active' | 'closed';
  messages: SmsMessage[];
  ticketId?: string;
  workspaceId?: string;
  createdAt: number;
  lastActivity: number;
}

// ---- JSONL persistence ----

const SMS_CONVERSATIONS_FILE = 'sms-conversations.jsonl';

function persistConversations(store: Map<string, SmsConversation>): void {
  writeJsonlFile(SMS_CONVERSATIONS_FILE, Array.from(store.values()));
}

// ---- Global singleton storage ----

declare global {
  var __cliaasSmsCons: Map<string, SmsConversation> | undefined;
  var __cliaasSmsConsLoaded: boolean | undefined;
}

function getStore(): Map<string, SmsConversation> {
  if (!global.__cliaasSmsCons) {
    global.__cliaasSmsCons = new Map();
  }
  // Load persisted conversations on first access
  if (!global.__cliaasSmsConsLoaded) {
    global.__cliaasSmsConsLoaded = true;
    const saved = readJsonlFile<SmsConversation>(SMS_CONVERSATIONS_FILE);
    if (saved.length > 0) {
      for (const conv of saved) {
        global.__cliaasSmsCons.set(conv.id, conv);
      }
    }
  }
  return global.__cliaasSmsCons;
}

// ---- Conversation operations ----

export function createConversation(
  phoneNumber: string,
  channel: 'sms' | 'whatsapp',
  customerName?: string,
  workspaceId?: string,
): SmsConversation {
  const store = getStore();
  const conversation: SmsConversation = {
    id: crypto.randomUUID(),
    phoneNumber,
    channel,
    customerName: customerName ?? phoneNumber,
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

export function getConversation(id: string, workspaceId?: string): SmsConversation | undefined {
  const conv = getStore().get(id);
  if (!conv) return undefined;
  // If workspace filtering is requested, verify ownership
  if (workspaceId && conv.workspaceId && conv.workspaceId !== workspaceId) {
    return undefined;
  }
  return conv;
}

export function getAllConversations(workspaceId?: string): SmsConversation[] {
  const store = getStore();
  let conversations = Array.from(store.values());
  if (workspaceId) {
    conversations = conversations.filter(c => !c.workspaceId || c.workspaceId === workspaceId);
  }
  return conversations.sort(
    (a, b) => b.lastActivity - a.lastActivity,
  );
}

export function addMessage(
  conversationId: string,
  direction: SmsMessage['direction'],
  body: string,
  sid?: string,
): SmsMessage | null {
  const store = getStore();
  const conversation = store.get(conversationId);
  if (!conversation) return null;

  const message: SmsMessage = {
    id: crypto.randomUUID(),
    conversationId,
    direction,
    body,
    sid,
    timestamp: Date.now(),
  };

  conversation.messages.push(message);
  conversation.lastActivity = Date.now();
  store.set(conversationId, conversation);
  persistConversations(store);
  return message;
}

export function findByPhone(phoneNumber: string): SmsConversation | undefined {
  const store = getStore();
  // Normalize: strip whatsapp: prefix for comparison
  const normalized = phoneNumber.replace(/^whatsapp:/, '');
  for (const conv of store.values()) {
    if (conv.phoneNumber === normalized || conv.phoneNumber === phoneNumber) {
      if (conv.status === 'active') return conv;
    }
  }
  return undefined;
}

export function closeConversation(id: string, workspaceId?: string): SmsConversation | null {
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
