const { generateShortId, isValidCodeId, parseCodeNumber } = require('../utils/qr');

/**
 * Data access layer for public.codes using @supabase/supabase-js.
 * Accepts either a Supabase client instance or a lazy { getClient() } provider.
 * All errors are sanitized so database details/keys are never exposed to callers.
 */
function createCodesRepo(supabaseOrProvider) {
  function requireDb() {
    const db =
      supabaseOrProvider && typeof supabaseOrProvider.getClient === 'function'
        ? supabaseOrProvider.getClient()
        : supabaseOrProvider;

    if (!db) {
      const err = new Error('Database is not configured. Check SUPABASE_URL and SUPABASE_SECRET_KEY.');
      err.statusCode = 503;
      throw err;
    }
    return db;
  }

  async function listCodes() {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .select('id, number, destination, locked, scan_count, created_at, updated_at')
      .order('number', { ascending: true });

    if (error) {
      throw new Error('Failed to fetch QR codes.');
    }
    return data || [];
  }

  async function getCodeById(id) {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .select('id, number, destination, locked, scan_count, created_at, updated_at')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new Error('Failed to fetch QR code.');
    }
    return data || null;
  }

  async function getCodeByNumber(number) {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .select('id, number, destination, locked, scan_count, created_at, updated_at')
      .eq('number', number)
      .maybeSingle();

    if (error) {
      throw new Error('Failed to fetch QR code.');
    }
    return data || null;
  }

  async function findCodeByIdentifier(identifier) {
    const trimmed = String(identifier || '').trim();
    if (!trimmed) return null;
    if (isValidCodeId(trimmed)) {
      return getCodeById(trimmed);
    }
    const num = parseCodeNumber(trimmed);
    if (num !== null) {
      return getCodeByNumber(num);
    }
    return null;
  }

  async function createBlankCodes(count) {
    const db = requireDb();
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const idSet = new Set();
      while (idSet.size < count) {
        idSet.add(generateShortId());
      }

      const rows = Array.from(idSet).map((id) => ({
        id,
        destination: null,
        locked: false,
        scan_count: 0,
      }));

      // Single batch insert
      const { data, error } = await db
        .from('codes')
        .insert(rows)
        .select('id, number, destination, locked, scan_count, created_at, updated_at');

      if (!error) {
        return (data || []).sort((a, b) => Number(a.number) - Number(b.number));
      }

      // Retry only on unique primary-key collision
      if (error.code === '23505' && attempt < maxAttempts) {
        continue;
      }

      throw new Error('Failed to generate QR codes.');
    }

    throw new Error('Failed to generate unique QR code IDs.');
  }

  async function setInitialDestination(id, destination) {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .update({
        destination,
        locked: true,
      })
      .eq('id', id)
      .is('destination', null)
      .select('id, number, destination, locked, scan_count, created_at, updated_at')
      .maybeSingle();

    if (error) {
      throw new Error('Failed to save QR code destination.');
    }
    return data || null;
  }

  async function unlockCode(id) {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .update({ locked: false })
      .eq('id', id)
      .select('id, number, destination, locked, scan_count, created_at, updated_at')
      .maybeSingle();

    if (error) {
      throw new Error('Failed to unlock QR code.');
    }
    return data || null;
  }

  async function relockCode(id) {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .update({ locked: true })
      .eq('id', id)
      .select('id, number, destination, locked, scan_count, created_at, updated_at')
      .maybeSingle();

    if (error) {
      throw new Error('Failed to lock QR code.');
    }
    return data || null;
  }

  async function updateUnlockedDestination(id, destination) {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .update({
        destination,
        locked: true,
      })
      .eq('id', id)
      .eq('locked', false)
      .select('id, number, destination, locked, scan_count, created_at, updated_at')
      .maybeSingle();

    if (error) {
      throw new Error('Failed to update QR code destination.');
    }
    return data || null;
  }

  async function deleteCode(id) {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new Error('Failed to delete QR code.');
    }
    return Boolean(data);
  }

  async function incrementScanCount(id) {
    const db = requireDb();
    const { data, error } = await db.rpc('increment_scan', { code_id: id });
    if (error) {
      throw new Error('Failed to increment scan count.');
    }
    return data;
  }

  return {
    listCodes,
    getCodeById,
    getCodeByNumber,
    findCodeByIdentifier,
    createBlankCodes,
    setInitialDestination,
    unlockCode,
    relockCode,
    updateUnlockedDestination,
    deleteCode,
    incrementScanCount,
  };
}

module.exports = { createCodesRepo };
