import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextRequest } from 'next/server';
import ProjectsPage from '@/app/(workspace)/projects/page';
import { GET } from '@/app/api/projects/route';
import { createProject, listProjects } from '@/lib/api/web-store';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams('sort=name'),
}));
vi.mock('@/lib/api/auth-guard', () => ({
  requireRuntimeUser: async () => ({ user: { user_id: 'projects-test' } }),
}));

const fetchProjects = vi.fn((path: string): Promise<Response> => GET(new NextRequest(new URL(path, 'http://web.test'))));

beforeEach(() => {
  globalThis.__astraWebStores = undefined;
  fetchProjects.mockReset();
  vi.stubGlobal('fetch', fetchProjects);
  for (let i = 1; i <= 25; i++) {
    createProject('projects-test', { name: `Atlas ${String(i).padStart(2, '0')}` });
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.__astraWebStores = undefined;
});

it('lets users open projects beyond the first 24 results in a sorted search', async () => {
  createProject('projects-test', { name: 'Aardvark' });
  const second = listProjects('projects-test', { q: 'Atlas', sort: 'name', cursor: '24' });
  expect(second.items.map(item => item.name)).toEqual(['Atlas 25']);
  render(<ProjectsPage />);
  await screen.findByText('Aardvark');
  fireEvent.change(screen.getByPlaceholderText('Search projects...'), { target: { value: 'Atlas' } });
  await screen.findByText('Atlas 24');
  expect(screen.getAllByText(/^Atlas /)).toHaveLength(24);
  expect(screen.queryByText('Atlas 25')).toBeNull();

  fireEvent.click(screen.getByText('Load more'));
  const last = await screen.findByText('Atlas 25');
  expect(last.closest('a')).toHaveAttribute('href', `/projects/${second.items[0].id}`);
  expect(screen.getAllByText(/^Atlas /)).toHaveLength(25);
  expect(screen.queryByText('Load more')).toBeNull();
  const url = new URL(fetchProjects.mock.calls.at(-1)![0], 'http://web.test');
  expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'Atlas', sort: 'name', cursor: '24' });
});

it('keeps earlier cards and retries the failed cursor without duplicate requests', async () => {
  render(<ProjectsPage />);
  await screen.findByText('Atlas 01');
  const pending = Promise.withResolvers<Response>();
  fetchProjects.mockReturnValueOnce(pending.promise);
  const button = screen.getByText('Load more').closest('button')!;
  fireEvent.click(button);
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(fetchProjects).toHaveBeenCalledTimes(2);
  await act(async () => pending.resolve(Response.json({ error: 'Page unavailable' }, { status: 503 })));
  expect(screen.getByText('Page unavailable')).toBeVisible();
  expect(screen.getByText('Atlas 01')).toBeVisible();
  fireEvent.click(screen.getByText('Load more'));
  await screen.findByText('Atlas 25');
  expect(fetchProjects.mock.calls[2][0]).toBe(fetchProjects.mock.calls[1][0]);
  expect(screen.queryByText('Page unavailable')).toBeNull();
});

it('discards a late page after the user searches for another project', async () => {
  createProject('projects-test', { name: 'Zephyr' });
  render(<ProjectsPage />);
  await screen.findByText('Atlas 01');
  const pending = Promise.withResolvers<Response>();
  fetchProjects.mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByText('Load more'));
  fireEvent.change(screen.getByPlaceholderText('Search projects...'), { target: { value: 'Atlas 25' } });
  await screen.findByText('Atlas 25');
  await act(async () => pending.resolve(Response.json(listProjects('projects-test', { sort: 'name', cursor: '24' }))));
  expect(screen.getAllByText(/^Atlas /)).toHaveLength(1);
  expect(screen.queryByText('Zephyr')).toBeNull();
  expect(screen.queryByText('Load more')).toBeNull();
});

it('shows each project once when a new project shifts the page boundary', async () => {
  render(<ProjectsPage />);
  await screen.findByText('Atlas 24');
  createProject('projects-test', { name: 'Aardvark' });
  fireEvent.click(screen.getByText('Load more'));
  await screen.findByText('Atlas 25');
  expect(screen.getAllByText('Atlas 24')).toHaveLength(1);
  expect(screen.getAllByText(/^Atlas /)).toHaveLength(25);
  expect(screen.queryByText('Load more')).toBeNull();
});

it('ignores a late page error after changing sort order', async () => {
  render(<ProjectsPage />);
  await screen.findByText('Atlas 01');
  const pending = Promise.withResolvers<Response>();
  fetchProjects.mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByText('Load more'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'created' } });
  await screen.findByText('Atlas 25');
  await act(async () => pending.reject(new Error('Stale failure')));
  expect(screen.queryByText('Stale failure')).toBeNull();
  expect(screen.getByText('Atlas 25')).toBeVisible();
  expect(fetchProjects.mock.calls.at(-1)![0]).toBe('/api/projects?sort=created');
});
