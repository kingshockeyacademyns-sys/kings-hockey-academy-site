export async function createRegistrationReplacement(client, kind, id) {
  const { data: preview, error: previewError } = await client.rpc('kha_replacement_preview', { p_kind: kind, p_id: String(id) });
  if (previewError) throw previewError;
  const fee = Number(preview?.fee_cents);
  if (preview?.fee_cents == null || !Number.isSafeInteger(fee) || fee < 0) throw new Error('The current fee could not be verified.');
  const amount = (fee / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' });
  const reason = window.prompt('Reason for creating a replacement registration (3–1000 characters):');
  if (reason === null) return false;
  if (reason.trim().length < 3 || reason.trim().length > 1000) throw new Error('Enter a reason of 3–1000 characters.');
  if (!window.confirm('Create a new registration at the current fee of ' + amount +
    '? The original stays cancelled with its payment and refund history. Existing details and consent will be copied. Review them before continuing.')) return false;
  const { error } = await client.rpc('kha_create_registration_replacement', {
    p_kind: kind, p_id: String(id), p_fee: fee, p_reason: reason.trim()
  });
  if (error) throw error;
  return true;
}
