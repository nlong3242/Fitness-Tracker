-- "Machine" is split three ways: "Pin-loaded machine", "Plate-loaded
-- machine" and "Cardio machine" (config.js EQUIPMENT). Built-ins get theirs
-- from builtin-exercises.json at start-up; Custom ones saved as "Machine"
-- follow here: cardio ones to Cardio machine, the rest to Pin-loaded machine
-- (the owner can change it to Plate-loaded on the exercise's page).
update exercise set equipment = 'Cardio machine' where equipment = 'Machine' and category = 'CARDIO';
update exercise set equipment = 'Pin-loaded machine' where equipment = 'Machine';
