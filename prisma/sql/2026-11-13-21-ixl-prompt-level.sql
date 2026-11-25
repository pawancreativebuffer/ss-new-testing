-- IXL is scored as a prompt level, the way the paper sheet scores it.
--
-- The school's weekly packet records IXL each day as "Ind / GP / VP / PP / FP"
-- with the lesson and grade beside it. The fixed IXL goal was set up with a
-- percentage instead, so staff typed a number the paper never asked for. Its
-- item becomes one prompt-level answer a day; the lesson and grade fields stay.
-- Days already saved as a percentage keep reading as before — the report and
-- the averages accept both.
UPDATE `goal_template_items` AS `i`
  JOIN `goal_templates` AS `t`
    ON `t`.`id` = `i`.`template_id`
   SET `i`.`input_type` = 'prompt_attempts',
       `i`.`attempts` = 1,
       `i`.`updated_at` = NOW()
 WHERE `t`.`is_fixed` = 1
   AND `t`.`name` LIKE '%IXL%'
   AND `i`.`input_type` = 'number'
   AND `i`.`deleted_at` IS NULL;
