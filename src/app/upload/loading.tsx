import React from 'react';
import { Container } from '@/components/ui';

export default function UploadLoading() {
  return (
    <div className="bg-paper min-h-screen py-8 sm:py-12">
      <Container className="max-w-4xl space-y-6">
        <div className="space-y-3">
          <div className="h-3 w-36 bg-bone animate-pulse" />
          <div className="h-9 w-72 bg-bone animate-pulse" />
          <div className="h-4 w-full max-w-lg bg-bone animate-pulse" />
        </div>
        <div className="h-64 bg-card border border-ink/15 animate-pulse" />
        <div className="h-80 bg-card border border-ink/15 animate-pulse" />
      </Container>
    </div>
  );
}
