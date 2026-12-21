// Deletion is deliberately separate from archiving. Financial history stays protected.
export async function purgeLibraryTest(client, kind, item) {
  const args = { p_kind: kind, p_id: item.id };
  const preview = await client.rpc('kha_purge_test_library_entry', args);
  if (preview.error) {
    return { error: { message: preview.error.code === 'PGRST202'
      ? 'The database update for financial test deletion has not been installed.'
      : preview.error.message } };
  }
  const p = preview.data;
  const expected = 'DELETE TEST ' + p.title;
  const confirmation = prompt(
    'Permanently delete this closed test ' + kind + '?\n\n' +
    p.registrations + ' registrations, ' + p.invoices + ' invoices, ' +
    p.payments + ' payments, ' + p.refunds + ' refunds and ' + p.audit_rows +
    ' linked audit records will be removed. Saved family player profiles remain.\n' +
    'This cannot be undone and does not refund real money.\n\nType exactly: ' + expected
  );
  if (confirmation !== expected) return { cancelled: true };
  const result = await client.rpc('kha_purge_test_library_entry', {
    ...args, p_confirmation: confirmation, p_execute: true
  });
  return { error: result.error };
}
export async function deleteLibraryTest(client, kind, item) {
  const confirmation = prompt(
    'Permanently delete this ' + kind + ' and its non-financial submissions? ' +
    'This cannot be undone. Type the exact title to continue.\n\n' + item.title
  );
  if (confirmation === null || confirmation !== item.title) return { cancelled: true };
  if (kind === 'tryout') {
    const result = await client.rpc('kha_delete_tryout_draft', {
      p_id: item.id, p_confirmation: confirmation
    });
    return { error: result.error?.code === 'PGRST202'
      ? { message: 'The tryout deletion update is unavailable. Please refresh and try again.' }
      : result.error };
  }
  const result = await client.rpc('kha_delete_library_test', {
    p_kind: kind, p_id: item.id, p_confirmation: confirmation
  });
  if (!result.error) return {};
  if (result.error.code !== 'PGRST202') return { error: result.error };

  // Older databases can still remove empty entries using existing permissions.
  if (kind === 'tryout') {
    const fallback = await client.rpc('kha_delete_empty_tryout', { p_id: item.id });
    return { error: fallback.error };
  }
  const { data: access, error: accessError } = await client.rpc('kha_my_access');
  if (accessError || !access?.is_master_admin) {
    return { error: { message: 'The database update is required to delete this program.' } };
  }
  const { count, error } = await client.from('registrations')
    .select('id', { count: 'exact', head: true }).eq('program_id', item.id);
  if (error || count === null || count === undefined) {
    return { error: { message: 'Could not verify that this program has no submissions.' } };
  }
  if (count) {
    return { error: { message: 'The database update is required to delete a program with submissions. Archive it to preserve history.' } };
  }
  const deletion = await client.from('programs').delete().eq('id', item.id)
    .eq('is_open', false).eq('is_schedule_approved', false).select('id');
  if (deletion.error || !deletion.data?.length) {
    return { error: deletion.error || { message: 'The program could not be deleted. Close and archive it first.' } };
  }
  return {};
}
