-- Contract source verification tables (owned by the API, not the indexer).
-- Safe to run repeatedly; does not touch any indexer table.

CREATE TABLE IF NOT EXISTS `verified_contract` (
  `contract_address` binary(20) NOT NULL,
  `name` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `file_name` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `language` varchar(16) CHARACTER SET utf8 COLLATE utf8_general_ci NOT NULL DEFAULT 'Solidity',
  `input_type` enum('single-file','standard-json') CHARACTER SET utf8 COLLATE utf8_general_ci NOT NULL,
  `compiler_version` varchar(64) CHARACTER SET utf8 COLLATE utf8_general_ci NOT NULL,
  `optimization_enabled` tinyint(1) NOT NULL,
  `optimization_runs` int(10) unsigned NOT NULL,
  `evm_version` varchar(32) CHARACTER SET utf8 COLLATE utf8_general_ci DEFAULT NULL,
  `license` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `match_type` enum('exact','partial') CHARACTER SET utf8 COLLATE utf8_general_ci NOT NULL,
  `creation_match` enum('exact','partial') CHARACTER SET utf8 COLLATE utf8_general_ci DEFAULT NULL,
  `constructor_arguments` mediumblob DEFAULT NULL,
  `abi` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `settings` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `verified_at` int(10) unsigned NOT NULL,
  PRIMARY KEY (`contract_address`),
  KEY `name` (`name`),
  KEY `verified_at` (`verified_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `verified_contract_source` (
  `contract_address` binary(20) NOT NULL,
  `file_index` int(10) unsigned NOT NULL,
  `path` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `content` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (`contract_address`,`file_index`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
