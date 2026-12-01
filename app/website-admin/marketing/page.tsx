"use client";

import React from 'react';
import MarketingStudioWorkspace from './MarketingStudioWorkspace';

export default function WebsiteAdminMarketingPage() {
  return (
    <main
      dir="rtl"
      className="phi-marketing marketing-page"
    >
      <div className="marketing-page-inner">
        <MarketingStudioWorkspace isFullPage={true} />
      </div>
    </main>
  );
}
