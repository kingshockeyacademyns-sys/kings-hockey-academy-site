// Deletion is deliberately separate from archiving. Financial history stays protected.
export async function deleteLibraryTest(client, kind, item) {
  const confirmation = prompt(
    'Permanently delete this ' + kind + ' and its non-financial submissions? ' +
    'This cannot be undone. Type the exact title to continue.\n\n' + item.title
  );
  if (confirmation === null || confirmation !== item.title) return { cancelled: true };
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
