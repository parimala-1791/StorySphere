begin;

create policy "authors upload inline story images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'story-images'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
