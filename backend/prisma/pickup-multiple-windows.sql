ALTER TABLE `PickupAvailability`
  ADD INDEX `PickupAvailability_locationId_date_idx` (`locationId`, `date`);

ALTER TABLE `PickupAvailability`
  DROP INDEX `PickupAvailability_locationId_date_key`;
