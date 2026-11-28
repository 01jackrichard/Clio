import React from 'react';
import { Container } from '@/components/ui';

export default function CollectionLoading() {
  return (
    <div className="bg-paper min-h-screen py-8 sm:py-12">
      <Container className="space-y-6">
        <div className="h-4 w-32 bg-bone animate-pulse" />
        <div className="p-6 sm:p-8 bg-card border border-ink/15 space-y-4">
          <div className="h-3 w-40 bg-bone animate-pulse" />
          <div className="h-8 w-2/3 bg-bone animate-pulse" />
          <div className="h-4 w-full max-w-xl bg-bone animate-pulse" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-48 bg-card border border-ink/15 animate-pulse" />
          ))}
        </div>
      </Container>
    </div>
  );
}
