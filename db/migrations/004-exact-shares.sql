ALTER TABLE expense_members ADD COLUMN exact_kop numeric
  CHECK (exact_kop > 0 AND exact_kop = trunc(exact_kop) AND exact_kop < 'Infinity'::numeric);
