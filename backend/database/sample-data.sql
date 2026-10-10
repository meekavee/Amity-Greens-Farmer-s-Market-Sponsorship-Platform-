USE amity_greens;

-- Development fixtures only. Do not run this seed in a production database.
SET @sample_password_hash = '$2a$12$FQv9vJZPQpWDrKbGN6/Zo.CNABIynRxVvfmhGycSDAfOk.Tj6GGDq';

INSERT INTO users (email, password_hash, role, email_verified)
VALUES
  ('demo.organizer@example.invalid', @sample_password_hash, 'organizer', TRUE),
  ('demo.sponsor.01@example.invalid', @sample_password_hash, 'sponsor', TRUE),
  ('demo.sponsor.02@example.invalid', @sample_password_hash, 'sponsor', TRUE),
  ('demo.sponsor.03@example.invalid', @sample_password_hash, 'sponsor', TRUE),
  ('demo.sponsor.04@example.invalid', @sample_password_hash, 'sponsor', TRUE),
  ('demo.sponsor.05@example.invalid', @sample_password_hash, 'sponsor', TRUE),
  ('demo.sponsor.06@example.invalid', @sample_password_hash, 'sponsor', TRUE),
  ('demo.sponsor.07@example.invalid', @sample_password_hash, 'sponsor', TRUE),
  ('demo.sponsor.08@example.invalid', @sample_password_hash, 'sponsor', TRUE),
  ('demo.sponsor.09@example.invalid', @sample_password_hash, 'sponsor', TRUE),
  ('demo.sponsor.10@example.invalid', @sample_password_hash, 'sponsor', TRUE)
ON DUPLICATE KEY UPDATE email = VALUES(email);

INSERT INTO sponsor_profiles
  (user_id, company_name, representative_name, phone, website, address)
SELECT u.id, sample.company_name, sample.representative_name,
  sample.phone, sample.website, sample.address
FROM users u
INNER JOIN (
  SELECT 'demo.sponsor.01@example.invalid' AS email, 'Sunrise Organics' AS company_name, 'Ava Martinez' AS representative_name, '555-0101' AS phone, 'https://sunrise.example.invalid' AS website, '12 Market Lane, Amity' AS address
  UNION ALL SELECT 'demo.sponsor.02@example.invalid', 'Farmers First Cooperative', 'Noah Chen', '555-0102', 'https://farmersfirst.example.invalid', '25 Orchard Road, Amity'
  UNION ALL SELECT 'demo.sponsor.03@example.invalid', 'Green Cart Grocers', 'Mia Johnson', '555-0103', 'https://greencart.example.invalid', '8 River Street, Amity'
  UNION ALL SELECT 'demo.sponsor.04@example.invalid', 'Harvest Table Cafe', 'Ethan Patel', '555-0104', 'https://harvesttable.example.invalid', '44 Garden Avenue, Amity'
  UNION ALL SELECT 'demo.sponsor.05@example.invalid', 'Meadow Dairy', 'Sofia Kim', '555-0105', 'https://meadowdairy.example.invalid', '19 Meadow Lane, Amity'
  UNION ALL SELECT 'demo.sponsor.06@example.invalid', 'BrightLeaf Nursery', 'Lucas Brown', '555-0106', 'https://brightleaf.example.invalid', '31 Seedling Way, Amity'
  UNION ALL SELECT 'demo.sponsor.07@example.invalid', 'Community Credit Union', 'Isabella Davis', '555-0107', 'https://communitycu.example.invalid', '6 Main Street, Amity'
  UNION ALL SELECT 'demo.sponsor.08@example.invalid', 'ClearSpring Water', 'Oliver Wilson', '555-0108', 'https://clearspring.example.invalid', '70 Brookside Drive, Amity'
  UNION ALL SELECT 'demo.sponsor.09@example.invalid', 'Good Grain Bakery', 'Amara Thompson', '555-0109', 'https://goodgrain.example.invalid', '3 Mill Road, Amity'
  UNION ALL SELECT 'demo.sponsor.10@example.invalid', 'Amity Local Radio', 'James Garcia', '555-0110', 'https://amityradio.example.invalid', '100 Station Square, Amity'
) AS sample ON sample.email = u.email
ON DUPLICATE KEY UPDATE
  company_name = VALUES(company_name),
  representative_name = VALUES(representative_name),
  phone = VALUES(phone),
  website = VALUES(website),
  address = VALUES(address);

CREATE TEMPORARY TABLE sample_application_fixtures (
  sample_key VARCHAR(20) NOT NULL PRIMARY KEY,
  sponsor_email VARCHAR(255) NOT NULL,
  category VARCHAR(100) NOT NULL,
  details TEXT NOT NULL,
  proposed_amount DECIMAL(12, 2) NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL
);

INSERT INTO sample_application_fixtures
  (sample_key, sponsor_email, category, details, proposed_amount, status)
VALUES
  ('SAMPLE-001', 'demo.sponsor.01@example.invalid', 'Financial', '[SAMPLE-001] Funds a seasonal produce stall for local growers.', 2500.00, 'pending'),
  ('SAMPLE-002', 'demo.sponsor.01@example.invalid', 'Promotional', '[SAMPLE-002] Co-branded recipe cards featuring market produce.', 600.00, 'approved'),
  ('SAMPLE-003', 'demo.sponsor.02@example.invalid', 'In-Kind', '[SAMPLE-003] Reusable crates and weighing scales for vendor booths.', 1200.00, 'pending'),
  ('SAMPLE-004', 'demo.sponsor.02@example.invalid', 'Financial', '[SAMPLE-004] Seasonal market-day grant with a clear activity budget.', 4000.00, 'approved'),
  ('SAMPLE-005', 'demo.sponsor.03@example.invalid', 'Financial', '[SAMPLE-005] Supports a community produce voucher table.', 1800.00, 'rejected'),
  ('SAMPLE-006', 'demo.sponsor.03@example.invalid', 'In-Kind', '[SAMPLE-006] Donates insulated bags for safe food transport.', 950.00, 'pending'),
  ('SAMPLE-007', 'demo.sponsor.04@example.invalid', 'Promotional', '[SAMPLE-007] Provides tasting vouchers and a market cooking demo.', 750.00, 'pending'),
  ('SAMPLE-008', 'demo.sponsor.04@example.invalid', 'Financial', '[SAMPLE-008] Funds accessible seating and shade at the market.', 3200.00, 'approved'),
  ('SAMPLE-009', 'demo.sponsor.05@example.invalid', 'In-Kind', '[SAMPLE-009] Supplies chilled storage containers for dairy vendors.', 1400.00, 'rejected'),
  ('SAMPLE-010', 'demo.sponsor.05@example.invalid', 'Promotional', '[SAMPLE-010] Offers family nutrition handouts at two market dates.', 500.00, 'pending'),
  ('SAMPLE-011', 'demo.sponsor.06@example.invalid', 'In-Kind', '[SAMPLE-011] Donates native seedlings for a grower education booth.', 1100.00, 'pending'),
  ('SAMPLE-012', 'demo.sponsor.06@example.invalid', 'Financial', '[SAMPLE-012] Supports a seed-saving workshop for local growers.', 2100.00, 'approved'),
  ('SAMPLE-013', 'demo.sponsor.07@example.invalid', 'Financial', '[SAMPLE-013] Funds fee waivers for first-time market vendors.', 5000.00, 'rejected'),
  ('SAMPLE-014', 'demo.sponsor.07@example.invalid', 'Promotional', '[SAMPLE-014] Provides financial-literacy activity materials.', 450.00, 'pending'),
  ('SAMPLE-015', 'demo.sponsor.08@example.invalid', 'In-Kind', '[SAMPLE-015] Supplies refill stations and reusable cups.', 1600.00, 'pending'),
  ('SAMPLE-016', 'demo.sponsor.08@example.invalid', 'Financial', '[SAMPLE-016] Supports market waste reduction and recycling stations.', 2800.00, 'approved'),
  ('SAMPLE-017', 'demo.sponsor.09@example.invalid', 'In-Kind', '[SAMPLE-017] Provides bread samples for a local-food showcase.', 700.00, 'rejected'),
  ('SAMPLE-018', 'demo.sponsor.09@example.invalid', 'Financial', '[SAMPLE-018] Supports a baking demonstration using market grains.', 1300.00, 'pending'),
  ('SAMPLE-019', 'demo.sponsor.10@example.invalid', 'Media', '[SAMPLE-019] Covers the opening market day and interviews vendors.', 900.00, 'pending'),
  ('SAMPLE-020', 'demo.sponsor.10@example.invalid', 'Media', '[SAMPLE-020] Produces a short audio feature on seasonal growers.', 1500.00, 'approved');

INSERT INTO sponsorship_applications
  (sponsor_id, company_name, representative_name, contact_email, phone,
   category, details, proposed_amount, status)
SELECT u.id, profile.company_name, profile.representative_name, u.email, profile.phone,
  fixture.category, fixture.details, fixture.proposed_amount, fixture.status
FROM sample_application_fixtures fixture
INNER JOIN users u ON u.email = fixture.sponsor_email
INNER JOIN sponsor_profiles profile ON profile.user_id = u.id
WHERE NOT EXISTS (
  SELECT 1
  FROM sponsorship_applications existing
  WHERE existing.sponsor_id = u.id AND existing.details = fixture.details
);

INSERT INTO application_status_history
  (application_id, changed_by_user_id, previous_status, new_status, remarks)
SELECT application.id, sponsor.id, NULL, 'pending', 'Development sample application submitted.'
FROM sample_application_fixtures fixture
INNER JOIN users sponsor ON sponsor.email = fixture.sponsor_email
INNER JOIN sponsorship_applications application
  ON application.sponsor_id = sponsor.id AND application.details = fixture.details
WHERE NOT EXISTS (
  SELECT 1
  FROM application_status_history history
  WHERE history.application_id = application.id
    AND history.new_status = 'pending'
    AND history.remarks = 'Development sample application submitted.'
);

INSERT INTO application_status_history
  (application_id, changed_by_user_id, previous_status, new_status, remarks)
SELECT application.id, organizer.id, 'pending', fixture.status,
  CONCAT('Development sample review: ', fixture.sample_key)
FROM sample_application_fixtures fixture
INNER JOIN users sponsor ON sponsor.email = fixture.sponsor_email
INNER JOIN users organizer ON organizer.email = 'demo.organizer@example.invalid'
INNER JOIN sponsorship_applications application
  ON application.sponsor_id = sponsor.id AND application.details = fixture.details
WHERE fixture.status <> 'pending'
  AND NOT EXISTS (
    SELECT 1
    FROM application_status_history history
    WHERE history.application_id = application.id
      AND history.new_status = fixture.status
      AND history.remarks = CONCAT('Development sample review: ', fixture.sample_key)
  );

INSERT INTO calendar_events
  (created_by_user_id, summary, description, location, application_id, starts_at, ends_at)
SELECT
  organizer.id,
  CONCAT('Amity Greens Sponsor Meeting - ', application.company_name),
  'Development sample meeting for an approved sponsor.',
  CASE MOD(CRC32(application.details), 5)
    WHEN 0 THEN 'Amity Greens Market Hall'
    WHEN 1 THEN 'Community Garden Pavilion'
    WHEN 2 THEN 'North Market Meeting Room'
    WHEN 3 THEN 'Online video call'
    ELSE 'Vendor Services Office'
  END,
  application.id,
  TIMESTAMP(
    DATE_ADD(CURRENT_DATE, INTERVAL (MOD(CRC32(CONCAT(application.details, ':day')), 30) + 1) DAY),
    MAKETIME(
      9 + MOD(CRC32(CONCAT(application.details, ':hour')), 8),
      IF(MOD(CRC32(CONCAT(application.details, ':minute')), 2) = 0, 0, 30),
      0
    )
  ),
  DATE_ADD(
    TIMESTAMP(
      DATE_ADD(CURRENT_DATE, INTERVAL (MOD(CRC32(CONCAT(application.details, ':day')), 30) + 1) DAY),
      MAKETIME(
        9 + MOD(CRC32(CONCAT(application.details, ':hour')), 8),
        IF(MOD(CRC32(CONCAT(application.details, ':minute')), 2) = 0, 0, 30),
        0
      )
    ),
    INTERVAL 1 HOUR
  )
FROM sponsorship_applications AS application
INNER JOIN users AS sponsor ON sponsor.id = application.sponsor_id
INNER JOIN users AS organizer ON organizer.email = 'demo.organizer@example.invalid'
WHERE sponsor.email LIKE 'demo.sponsor.%@example.invalid'
  AND application.details LIKE '[SAMPLE-%'
  AND application.status = 'approved'
  AND NOT EXISTS (
    SELECT 1
    FROM calendar_events AS existing
    WHERE existing.application_id = application.id
  );

INSERT INTO notifications
  (user_id, notification_type, title, message, related_application_id, related_calendar_event_id)
SELECT sponsor.id,
  'meeting_scheduled',
  'Sponsor meeting scheduled',
  CONCAT(
    'Your sponsorship meeting is scheduled for ',
    DATE_FORMAT(events.starts_at, '%W, %M %e, %Y at %l:%i %p'),
    IF(events.location IS NULL OR events.location = '', '', CONCAT(' at ', events.location)),
    '.'
  ),
  application.id,
  events.id
FROM sponsorship_applications AS application
INNER JOIN users AS sponsor ON sponsor.id = application.sponsor_id
INNER JOIN calendar_events AS events ON events.application_id = application.id
WHERE sponsor.email LIKE 'demo.sponsor.%@example.invalid'
  AND application.details LIKE '[SAMPLE-%'
  AND application.status = 'approved'
  AND NOT EXISTS (
    SELECT 1
    FROM notifications AS existing
    WHERE existing.related_calendar_event_id = events.id
      AND existing.notification_type = 'meeting_scheduled'
  );

DROP TEMPORARY TABLE sample_application_fixtures;