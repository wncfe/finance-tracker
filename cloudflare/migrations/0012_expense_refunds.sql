-- Full refunds preserve the expense and its original amount, date and week.
ALTER TABLE expenses ADD COLUMN refunded INTEGER NOT NULL DEFAULT 0 CHECK (refunded IN (0, 1));
