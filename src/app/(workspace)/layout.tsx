import type { ReactNode } from 'react';
import { WorkspaceShell } from '@/components/workspace-shell';
import { getWorkspace } from '@/lib/server/workspace';
export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { user, profile, plan, ready, ai } = await getWorkspace();
  return (
    <WorkspaceShell
      account={user ? { name: profile?.display_name ?? '', plan: ready ? plan.id : undefined } : null}
      ai={ai}
    >
      {children}
    </WorkspaceShell>
  );
}
