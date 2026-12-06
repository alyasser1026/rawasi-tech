import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAdminCatalogMutationPayload,
  extractMediaIdFromUrl,
  normalizeStoreSearchText,
  sanitizeStoreProductImageUrl,
  tokenizeStoreSearchQuery,
  validateBulkStockAction,
} from '../lib/store-catalog-admin.ts';

test('normalizes Arabic text and Indic numerals matching database phi_normalize_arabic', () => {
  assert.equal(normalizeStoreSearchText('قفل ذكي أبواب ١٢٣'), 'قفل ذكي ابواب 123');
  assert.equal(normalizeStoreSearchText('سيراميك بورسلين شطفة'), 'سيراميك بورسلان شطفه');
  assert.deepEqual(tokenizeStoreSearchQuery('دهان جوتن، أبيض ٥٠٠'), ['دهان', 'جوتن', 'ابيض', '500']);
});

test('extracts mediaId from /api/store-media URLs and validates image URLs', () => {
  assert.equal(extractMediaIdFromUrl('/api/store-media/spin_1234abcd'), 'spin_1234abcd');
  assert.equal(extractMediaIdFromUrl('https://cdn.example.com/a.webp'), null);
  assert.equal(sanitizeStoreProductImageUrl('https://example.com/img.jpg').ok, true);
  assert.equal(sanitizeStoreProductImageUrl('/products/smart-lock.jpg').ok, true);
  assert.equal(sanitizeStoreProductImageUrl('javascript:alert(1)').ok, false);
});

test('builds whitelisted create and partial patch payloads safely', () => {
  const created = buildAdminCatalogMutationPayload(
    {
      name: 'قفل ذكي برو',
      category: 'smart_home',
      price: '4500',
      oldPrice: 5200,
      installPrice: 350,
      description: 'قفل بالبصمة والواي فاي',
      specs: 'بصمة، كود، واي فاي',
      imageUrl: '/api/store-media/spin_abc12345',
    },
    'create'
  );
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.payload.name, 'قفل ذكي برو');
    assert.equal(created.payload.price, 4500);
    assert.equal(created.payload.old_price, 5200);
    assert.equal(created.payload.install_price, 350);
    assert.equal(created.payload.media_id, 'spin_abc12345');
    assert.deepEqual(created.payload.specs, ['بصمة', 'كود', 'واي فاي']);
  }

  // Switching from Telegram media to external URL clears stale media_id
  const patchedUrl = buildAdminCatalogMutationPayload(
    {
      price: 199.5,
      imageUrl: 'https://example.com/new-photo.webp',
      description: 'وصف محدث',
    },
    'patch'
  );
  assert.equal(patchedUrl.ok, true);
  if (patchedUrl.ok) {
    assert.equal(patchedUrl.payload.price, 199.5);
    assert.equal(patchedUrl.payload.image_url, 'https://example.com/new-photo.webp');
    assert.equal(patchedUrl.payload.media_id, null);
    assert.equal(patchedUrl.payload.description, 'وصف محدث');
  }

  const invalid = buildAdminCatalogMutationPayload({ price: -10 }, 'patch');
  assert.equal(invalid.ok, false);
});

test('validates bulk stock update actions for all products or single category', () => {
  const bulkOut = validateBulkStockAction({ action: 'bulk_stock', inStock: false, category: 'all' });
  assert.equal(bulkOut.ok, true);
  if (bulkOut.ok) {
    assert.equal(bulkOut.inStock, false);
    assert.equal(bulkOut.category, 'all');
  }

  const bulkCatIn = validateBulkStockAction({ action: 'bulk_stock', inStock: true, category: 'smart_home' });
  assert.equal(bulkCatIn.ok, true);
  if (bulkCatIn.ok) {
    assert.equal(bulkCatIn.inStock, true);
    assert.equal(bulkCatIn.category, 'smart_home');
  }

  assert.equal(validateBulkStockAction({ inStock: 'yes' }).ok, false);
  assert.equal(validateBulkStockAction({ inStock: false, category: 'invalid_cat' }).ok, false);
});
