-- When a new user signs up through Supabase Auth, automatically:
--   1. create their PaySplit profile (name comes from the sign-up form)
--   2. create their ledger "salary" account (where salary lands in the books)

-- Each user has exactly ONE salary account in the ledger
CREATE UNIQUE INDEX one_salary_ledger_per_user
  ON ledger_accounts(user_id) WHERE type = 'salary';

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, first_name, last_name, email)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'first_name', ''),
    COALESCE(NEW.raw_user_meta_data->>'last_name', ''),
    NEW.email
  );

  INSERT INTO public.ledger_accounts (user_id, type)
  VALUES (NEW.id, 'salary');

  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();