-- شغّل هذا الملف مرة واحدة، بعد أن يسجّل المدير أول حساب على الموقع وقبل إرسال الرابط لأي شخص آخر.
do $$ begin
  if (select count(*) from auth.users) <> 1 then
    raise exception 'المطلوب حساب واحد مسجل بالضبط، والموجود: %', (select count(*) from auth.users);
  end if;
  perform public.bootstrap_first_admin((select id from auth.users));
end $$;
select name as "المدير", status as "الحالة" from public.users;
