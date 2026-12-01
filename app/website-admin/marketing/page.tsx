"use client";

import React from 'react';
import MarketingStudioWorkspace from './MarketingStudioWorkspace';

export default function WebsiteAdminMarketingPage() {
  return (
    <main
      dir="rtl"
      className="min-h-screen bg-[var(--surface-page,#0b0f17)] px-4 py-6 sm:px-6 lg:px-10"
    >
      <div className="mx-auto max-w-[1440px]">
        <MarketingStudioWorkspace isFullPage={true} />
      </div>
    </main>
  );
}
