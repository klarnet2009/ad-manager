import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Component, useState, type ReactNode } from 'react';
import DashboardError from '@/app/dashboard/error';

/** What Next.js puts around the page. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError = (error: Error) => ({ error });
  render() {
    return this.state.error ? <DashboardError error={this.state.error} retry={() => this.setState({ error: null })} /> : this.props.children;
  }
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('error page of the dashboard', () => {
  it('reads the data again on "Try again", and leaves what is on screen around it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const readPage = vi.fn().mockResolvedValueOnce({ names: null }).mockResolvedValue({ names: ['Jane'] });
    const readShell = vi.fn(async () => 'shell');
    function Page() {
      const { data } = useQuery<{ names: string[] }>({ queryKey: ['page'], queryFn: readPage, staleTime: 60_000 });
      return <p>{data?.names.join()}</p>;
    }
    function Shell({ children }: { children: ReactNode }) {
      useQuery({ queryKey: ['shell'], queryFn: readShell, staleTime: 60_000 });
      return children;
    }
    function App() {
      const [client] = useState(() => new QueryClient());
      return <QueryClientProvider client={client}><Shell><Boundary><Page /></Boundary></Shell></QueryClientProvider>;
    }
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Jane')).toBeTruthy();
    expect(readPage).toHaveBeenCalledTimes(2);
    expect(readShell).toHaveBeenCalledTimes(1);
  });
});
