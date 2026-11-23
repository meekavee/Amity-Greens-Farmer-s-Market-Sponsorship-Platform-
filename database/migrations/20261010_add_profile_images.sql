ALTER TABLE users
  ADD COLUMN profile_image_data MEDIUMBLOB NULL AFTER role,
  ADD COLUMN profile_image_mime_type VARCHAR(100) NULL AFTER profile_image_data;
