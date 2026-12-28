-- Rolls back 0015: restores the execute rights the functions had before it. This reopens the approval functions to visitors.
do $$ declare f text; begin
  foreach f in array array['approval_is_approved(uuid)', 'approval_stage_state(uuid,int)', 'approval_status(uuid)', 'can_see_approval(uuid)', 'decide_approval(uuid,text,text)', 'request_approval(text,text,text,text)',
    'resubmit_approval(uuid)', 'void_approval_on_change(uuid,text)', 'publish_episode(bigint,text)', 'expenses_require_approval()', 'design_official_fields(jsonb,jsonb)', 'design_history_guard()', 'design_state_guard()',
    'design_themes_guard()', 'design_truncate_guard()'] loop
    if to_regprocedure('public.' || f) is not null then execute format('grant execute on function public.%s to public', f); end if;
  end loop;
end $$;
