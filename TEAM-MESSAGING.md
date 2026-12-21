# Team messaging

The account dashboard links to Messages for accounts with current team assignments.
The composer offers Group chat and New private chat. Choose a team and age group
to find current members, then select one or more people for a private chat.
Only the selected accounts and the sender can access that private chat. Assigned
staff can start the group chat for everyone in the team and age group.
Staff can post team announcements, start private family conversations and discuss
team matters with other assigned staff. Families can start or reply to their own
team conversations. Announcements are read-only for families.
Assigned staff can also start group discussions. Current families and assigned
staff in the selected team and age group can read and reply to them.
Families can also start a private conversation with one other parent assigned to
the same team and age group. These conversations are visible to the two parent
accounts only. Both accounts must retain their assignment for access to continue.

Access is checked by Supabase on every request. Family conversations are scoped to
one family, team and age group. Staff discussions are visible only to staff assigned
to that team and age group. Removing an assignment removes access to that scope.
Administrators can pause messaging and review reported messages from Messages in
the admin menu. Reports can be resolved or the reported message hidden.

## Deployment

Apply the migrations in order:

1. `supabase/migrations/202612200005_team_messaging.sql`
2. `supabase/migrations/202612200006_messaging_display_names.sql`
3. `supabase/migrations/202612200007_messaging_family_names.sql`
4. `supabase/migrations/202612200008_messaging_recipient_disambiguation.sql`
5. `supabase/migrations/202612200009_personal_conversation_delete.sql`
6. `supabase/migrations/202612200010_parent_private_messaging.sql`
7. `supabase/migrations/202612200011_team_group_discussions.sql`
8. `supabase/migrations/202612200012_chat_recipients.sql`
9. `supabase/migrations/202612200013_message_role_priority.sql`
10. `supabase/migrations/202612200014_messaging_dashboard.sql`

Delete for me hides the conversation and its existing messages for the current
account only. Other participants retain their history. A later message can
bring the conversation back with only messages newer than the personal deletion.
Team and age-group access is checked on every database request using current
roster and staff assignments.

Assigned staff see the family account email alongside the name when choosing a
recipient. Private conversations remain attached to the account originally
selected; changing a display name does not redirect messages.

The site checks for the database functions before showing account links. The
messaging switch is enabled on installation and can be paused in the admin page.
The first release uses in-app unread indicators and periodic inbox refresh.
Email and push notifications are not enabled.

Before broad use, verify with test accounts from two different teams. Check that
a family cannot read another family's messages or staff discussions, that staff
cannot access another team's conversations, and that an administrator can review
a report and pause and resume messaging. No test messages need to be sent to real
families.
