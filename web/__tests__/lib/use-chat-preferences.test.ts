import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { useChatPreferences } from '@/hooks/use-chat-preferences';
import { getEdgeStatus, updateChatModel, updateChatWorkspaceSelection } from '@/lib/api/chats';
import type { ChatDetail, EdgeStatusResponse } from '@/lib/api/types';

const addToast = vi.fn();
vi.mock('@/components/ui/toast', () => ({
  useToast: () => ({ addToast }),
}));
vi.mock('@/lib/api/chats', () => ({
  getEdgeStatus: vi.fn(),
  updateChatModel: vi.fn(),
  updateChatWorkspaceSelection: vi.fn(),
}));

const timestamp = '2026-01-01T00:00:00Z';

function makeDetail(): ChatDetail {
  return {
    chat: {
      id: 'chat-1',
      title: 'Test Chat',
      projectId: null,
      model: 'gpt-5',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [],
  };
}

function makeEdge(id: string): EdgeStatusResponse['edges'][number] {
  return {
    edge_agent_id: id,
    hostname: `${id}.local`,
    workspace_dir: `/work/${id}`,
    connected_secs: 10,
  };
}

function renderPreferences() {
  return renderHook(() => {
    const [detail, setDetail] = useState<ChatDetail>(makeDetail);
    return useChatPreferences('owner-1', detail, setDetail);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(updateChatModel).mockResolvedValue(makeDetail());
  vi.mocked(updateChatWorkspaceSelection).mockResolvedValue(makeDetail());
});

describe('useChatPreferences refreshEdgeWorkspaces', () => {
  it('ignores a stale refresh response that resolves after a newer refresh', async () => {
    const first = Promise.withResolvers<EdgeStatusResponse>();
    const second = Promise.withResolvers<EdgeStatusResponse>();
    vi.mocked(getEdgeStatus)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderPreferences();

    let secondRefresh!: Promise<void>;
    act(() => {
      secondRefresh = result.current.refreshEdgeWorkspaces();
    });

    await act(async () => {
      second.resolve({ edges: [makeEdge('fresh-edge')] });
      await secondRefresh;
    });

    expect(result.current.edgeWorkspaces.map((e) => e.edge_agent_id)).toEqual(['fresh-edge']);
    expect(result.current.edgeWorkspacesLoading).toBe(false);
    expect(result.current.edgeWorkspacesError).toBeNull();

    await act(async () => {
      first.resolve({ edges: [makeEdge('stale-edge')] });
      await first.promise;
    });

    expect(result.current.edgeWorkspaces.map((e) => e.edge_agent_id)).toEqual(['fresh-edge']);
    expect(result.current.edgeWorkspacesLoading).toBe(false);
    expect(result.current.edgeWorkspacesError).toBeNull();
  });

  it('ignores a stale refresh error and keeps loading true while a newer refresh is in flight', async () => {
    const first = Promise.withResolvers<EdgeStatusResponse>();
    const second = Promise.withResolvers<EdgeStatusResponse>();
    vi.mocked(getEdgeStatus)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderPreferences();

    let secondRefresh!: Promise<void>;
    act(() => {
      secondRefresh = result.current.refreshEdgeWorkspaces();
    });

    // First request fails while second request is still pending.
    await act(async () => {
      first.reject(new Error('stale network failure'));
      await first.promise.catch(() => {});
    });

    expect(result.current.edgeWorkspacesError).toBeNull();
    expect(result.current.edgeWorkspacesLoading).toBe(true);

    await act(async () => {
      second.resolve({ edges: [makeEdge('fresh-edge')] });
      await secondRefresh;
    });

    expect(result.current.edgeWorkspaces.map((e) => e.edge_agent_id)).toEqual(['fresh-edge']);
    expect(result.current.edgeWorkspacesError).toBeNull();
    expect(result.current.edgeWorkspacesLoading).toBe(false);
  });

  it('ignores a late stale error that rejects after a newer refresh has already succeeded', async () => {
    const first = Promise.withResolvers<EdgeStatusResponse>();
    const second = Promise.withResolvers<EdgeStatusResponse>();
    vi.mocked(getEdgeStatus)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderPreferences();

    let secondRefresh!: Promise<void>;
    act(() => {
      secondRefresh = result.current.refreshEdgeWorkspaces();
    });

    await act(async () => {
      second.resolve({ edges: [makeEdge('fresh-edge')] });
      await secondRefresh;
    });

    await act(async () => {
      first.reject(new Error('late stale failure'));
      await first.promise.catch(() => {});
    });

    expect(result.current.edgeWorkspaces.map((e) => e.edge_agent_id)).toEqual(['fresh-edge']);
    expect(result.current.edgeWorkspacesError).toBeNull();
    expect(result.current.edgeWorkspacesLoading).toBe(false);
  });
});
