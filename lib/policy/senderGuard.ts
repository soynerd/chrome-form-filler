import { LIMITS } from '../shared/constants';
import { byteLength } from '../shared/normalize';
import { isOpaqueOrigin, parseOriginInfo } from '../shared/origin';
import {
  AdminMessageSchema,
  ContentMessageSchema,
  type AdminMessage,
  type ContentMessage,
} from '../shared/schemas';

export type ValidatedMessage =
  | {
      kind: 'admin';
      message: AdminMessage;
    }
  | {
      kind: 'content';
      message: ContentMessage;
      tabId: number;
      frameId: number;
      senderOrigin: string;
      topOrigin: string;
      isTopFrame: boolean;
    };

export function validateIncomingMessage(
  rawMessage: unknown,
  sender: Browser.runtime.MessageSender,
  extensionId: string,
  extensionBaseUrl: string,
): { ok: true; value: ValidatedMessage } | { ok: false; error: string } {
  // 1. Verify sender belongs to this extension
  if (!sender || sender.id !== extensionId) {
    return { ok: false, error: 'Rejected message from untrusted sender.' };
  }

  // 2. Enforce strict message size limit
  let serialized: string;
  try {
    serialized = JSON.stringify(rawMessage);
  } catch {
    return { ok: false, error: 'Unserializable message payload.' };
  }
  if (byteLength(serialized) > LIMITS.MAX_MESSAGE_BYTES) {
    return { ok: false, error: 'Message exceeds maximum permitted size.' };
  }

  if (!rawMessage || typeof rawMessage !== 'object' || typeof (rawMessage as { type?: unknown }).type !== 'string') {
    return { ok: false, error: 'Malformed message envelope.' };
  }

  const msgType = (rawMessage as { type: string }).type;

  // 3. Admin messages MUST come from trusted top-level extension pages (popup / options tab or dialog).
  // Note: Chrome/Firefox populate `sender.tab` when options.html runs in a tab, while content scripts
  // always report the host page's http(s) URL as `sender.url`.
  if (msgType.startsWith('admin:')) {
    const senderUrl = sender.url ?? '';
    const isTopLevelFrame = sender.frameId === undefined || sender.frameId === 0;
    const isExtensionPage = senderUrl.startsWith(extensionBaseUrl) && isTopLevelFrame;
    if (!isExtensionPage) {
      return { ok: false, error: 'Admin commands are restricted to extension pages.' };
    }
    const parsed = AdminMessageSchema.safeParse(rawMessage);
    if (!parsed.success) {
      return { ok: false, error: 'Invalid admin message schema.' };
    }
    return { ok: true, value: { kind: 'admin', message: parsed.data } };
  }

  // 4. Content messages MUST come from a tab frame with verifiable origin matching payload
  if (msgType.startsWith('content:')) {
    const tabId = sender.tab?.id;
    const frameId = sender.frameId;
    if (typeof tabId !== 'number' || typeof frameId !== 'number') {
      return { ok: false, error: 'Content message missing tab or frame identity.' };
    }

    const parsed = ContentMessageSchema.safeParse(rawMessage);
    if (!parsed.success) {
      return { ok: false, error: 'Invalid content message schema.' };
    }

    const senderUrl = sender.url ?? '';
    const originInfo = parseOriginInfo(senderUrl);
    if (!originInfo.valid || originInfo.isBlockedBrowserPage || isOpaqueOrigin(originInfo.origin)) {
      return { ok: false, error: 'Content message from opaque or unsupported origin.' };
    }

    // Verify claimed frame origin matches browser-verified sender URL origin
    if ('frameOrigin' in parsed.data && parsed.data.frameOrigin !== originInfo.origin) {
      return { ok: false, error: 'Frame origin mismatch rejected.' };
    }

    const isTopFrame = frameId === 0;
    const tabUrlInfo = parseOriginInfo(sender.tab?.url);
    // Prefer browser-verified tab.url origin when available
    const topOrigin = isTopFrame
      ? originInfo.origin
      : tabUrlInfo.valid
        ? tabUrlInfo.origin
        : (parsed.data as { topOrigin?: string }).topOrigin ?? '';

    return {
      ok: true,
      value: {
        kind: 'content',
        message: parsed.data,
        tabId,
        frameId,
        senderOrigin: originInfo.origin,
        topOrigin,
        isTopFrame,
      },
    };
  }

  return { ok: false, error: 'Unknown message namespace.' };
}
