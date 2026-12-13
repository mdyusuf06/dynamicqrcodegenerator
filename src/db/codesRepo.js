const { generateShortId } = require('../utils/qr');

/**
 * Data access layer for public.codes using @supabase/supabase-js (service_role).
 * All errors are sanitized so database details/keys are never exposed to callers.
 */
function createCodesRepo(supabase) {
  async function listCodes() {
    const { data, error } = await supabase
      .from('codes')
      .select('id, number, destination, locked, scan_count, created_at, updated_at')
      .order('number', { ascending: true });

    if (error) {
      throw new Error('Failed to fetch QR codes.');
    }
    return data || [];
  }

  async function getCodeById(id) {
    const { data, error } = await supabase
      .from('codes')
      .select('id, number, destination, locked, scan_count, created_at, updated_at')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new Error('Failed to fetch QR code.');
    }
    return data || null;
  }

  async function createBlankCodes(count) {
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
      const { data, error } = await supabase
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
    const { data, error } = await supabase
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
    const { data, error } = await supabase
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
    const { data, error } = await supabase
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
    const { data, error } = await supabase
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
    const { data, error } = await supabase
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
    const { data, error } = await supabase.rpc('increment_scan', { code_id: id });
    if (error) {
      throw new Error('Failed to increment scan count.');
    }
    return data;
  }

  return {
    listCodes,
    getCodeById,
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
