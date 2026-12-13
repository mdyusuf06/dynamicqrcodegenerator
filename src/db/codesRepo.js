const { generateShortId, isValidCodeId, parseCodeNumber } = require('../utils/qr');

const CODE_COLUMNS =
  'id, number, name, type, direct, upi_id, upi_name, picker, destination, locked, scan_count, created_at, updated_at';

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
      .select(CODE_COLUMNS)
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
      .select(CODE_COLUMNS)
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
      .select(CODE_COLUMNS)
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

  async function createBlankCodes(countOrOpts, maybeName = null) {
    const db = requireDb();
    const maxAttempts = 3;
    const opts =
      typeof countOrOpts === 'object' && countOrOpts !== null
        ? countOrOpts
        : { count: countOrOpts, name: maybeName };

    const count = opts.count;
    const cleanName = typeof opts.name === 'string' && opts.name.trim() ? opts.name.trim() : null;
    const type = opts.type === 'upi' ? 'upi' : 'normal';
    const direct = Boolean(opts.direct && type === 'upi');
    const upiId = opts.upiId || null;
    const upiName = opts.upiName || null;
    const picker =
      type === 'upi' && !direct
        ? opts.picker !== undefined
          ? Boolean(opts.picker)
          : true
        : true;
    const destination = opts.destination || null;
    const locked = Boolean(opts.locked);

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const idSet = new Set();
      while (idSet.size < count) {
        idSet.add(generateShortId());
      }

      const rows = Array.from(idSet).map((id) => ({
        id,
        name: cleanName,
        type,
        direct,
        upi_id: upiId,
        upi_name: upiName,
        picker,
        destination,
        locked,
        scan_count: 0,
      }));

      // Single batch insert
      const { data, error } = await db
        .from('codes')
        .insert(rows)
        .select(CODE_COLUMNS);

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

  async function updateCodeName(id, name) {
    const db = requireDb();
    const cleanName = typeof name === 'string' && name.trim() ? name.trim() : null;
    const { data, error } = await db
      .from('codes')
      .update({ name: cleanName })
      .eq('id', id)
      .select(CODE_COLUMNS)
      .maybeSingle();

    if (error) {
      throw new Error('Failed to update QR code name.');
    }
    return data || null;
  }

  async function updateCodePicker(id, picker) {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .update({ picker: Boolean(picker) })
      .eq('id', id)
      .eq('type', 'upi')
      .eq('direct', false)
      .select(CODE_COLUMNS)
      .maybeSingle();

    if (error) {
      throw new Error('Failed to update QR picker setting.');
    }
    return data || null;
  }

  async function setInitialDestination(id, destination, extra = {}) {
    const db = requireDb();
    const patch = {
      destination,
      locked: true,
    };
    if (Object.prototype.hasOwnProperty.call(extra, 'upiId')) {
      patch.upi_id = extra.upiId;
    }
    if (Object.prototype.hasOwnProperty.call(extra, 'upiName')) {
      patch.upi_name = extra.upiName;
    }

    const { data, error } = await db
      .from('codes')
      .update(patch)
      .eq('id', id)
      .eq('direct', false)
      .is('destination', null)
      .select(CODE_COLUMNS)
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
      .eq('direct', false)
      .select(CODE_COLUMNS)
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
      .select(CODE_COLUMNS)
      .maybeSingle();

    if (error) {
      throw new Error('Failed to lock QR code.');
    }
    return data || null;
  }

  async function updateUnlockedDestination(id, destination, extra = {}) {
    const db = requireDb();
    const patch = {
      destination,
      locked: true,
    };
    if (Object.prototype.hasOwnProperty.call(extra, 'upiId')) {
      patch.upi_id = extra.upiId;
    }
    if (Object.prototype.hasOwnProperty.call(extra, 'upiName')) {
      patch.upi_name = extra.upiName;
    }

    const { data, error } = await db
      .from('codes')
      .update(patch)
      .eq('id', id)
      .eq('direct', false)
      .eq('locked', false)
      .select(CODE_COLUMNS)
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

  async function deleteCodesByIds(ids) {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .delete()
      .in('id', ids)
      .select('id');

    if (error) {
      throw new Error('Failed to delete selected QR codes.');
    }
    return (data || []).length;
  }

  async function deleteAllCodes() {
    const db = requireDb();
    const { data, error } = await db
      .from('codes')
      .delete()
      .neq('id', '')
      .select('id');

    if (error) {
      throw new Error('Failed to delete all QR codes.');
    }
    return (data || []).length;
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
    updateCodeName,
    updateCodePicker,
    setInitialDestination,
    unlockCode,
    relockCode,
    updateUnlockedDestination,
    deleteCode,
    deleteCodesByIds,
    deleteAllCodes,
    incrementScanCount,
  };
}

module.exports = { createCodesRepo };
