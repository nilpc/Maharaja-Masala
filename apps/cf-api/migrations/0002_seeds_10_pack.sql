UPDATE shop_catalog
SET data = json_set(
      data,
      '$.size', '₹10 pack',
      '$.description', 'Whole Jeera seeds in a ₹10 pouch. Bloom in hot oil or ghee for a fragrant tempering base.'
    ),
    version = version + 1
WHERE id = 'seeds'
  AND json_extract(data, '$.size') = 'Weight on request';
