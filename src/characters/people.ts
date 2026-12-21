/**
 * Personnes réalistes proposées dans le créateur : avatars de la banque « Microsoft Rocketbox »
 * (github.com/microsoft/Microsoft-Rocketbox, licence MIT), convertis par tools/rocketbox/convert.sh
 * en public/models/people/<id>.glb. Les prénoms sont les nôtres.
 */
export type Person = { id: string; name: string; sex: 'f' | 'm'; src: string };

export const PEOPLE: Person[] = [
  { id: 'f01', name: 'Léa', sex: 'f', src: 'Female_Adult_01' },
  { id: 'f02', name: 'Claire', sex: 'f', src: 'Female_Adult_02' },
  { id: 'f03', name: 'Maya', sex: 'f', src: 'Female_Adult_03' },
  { id: 'f04', name: 'Jade', sex: 'f', src: 'Female_Adult_04' },
  { id: 'f05', name: 'Inès', sex: 'f', src: 'Female_Adult_05' },
  { id: 'f06', name: 'Samira', sex: 'f', src: 'Female_Adult_06' },
  { id: 'f07', name: 'Camille', sex: 'f', src: 'Female_Adult_07' },
  { id: 'f08', name: 'Chloé', sex: 'f', src: 'Female_Adult_08' },
  { id: 'f09', name: 'Hélène', sex: 'f', src: 'Female_Adult_09' },
  { id: 'f10', name: 'Nadia', sex: 'f', src: 'Female_Adult_10' },
  { id: 'f11', name: 'Yasmine', sex: 'f', src: 'Female_Adult_11' },
  { id: 'f12', name: 'Zoé', sex: 'f', src: 'Female_Adult_12' },
  { id: 'f13', name: 'Manon', sex: 'f', src: 'Female_Adult_13' },
  { id: 'f14', name: 'Élise', sex: 'f', src: 'Female_Adult_14' },
  { id: 'f15', name: 'Julie', sex: 'f', src: 'Female_Adult_15' },
  { id: 'f16', name: 'Aïcha', sex: 'f', src: 'Female_Adult_16' },
  { id: 'f17', name: 'Emma', sex: 'f', src: 'Female_Adult_17' },
  { id: 'f01p', name: 'Lou', sex: 'f', src: 'Female_Party_01' },
  { id: 'f02p', name: 'Nina', sex: 'f', src: 'Female_Party_02' },
  { id: 'm01', name: 'Hugo', sex: 'm', src: 'Male_Adult_01' },
  { id: 'm02', name: 'Thomas', sex: 'm', src: 'Male_Adult_02' },
  { id: 'm03', name: 'Marc', sex: 'm', src: 'Male_Adult_03' },
  { id: 'm04', name: 'Ilyes', sex: 'm', src: 'Male_Adult_04' },
  { id: 'm05', name: 'Bruno', sex: 'm', src: 'Male_Adult_05' },
  { id: 'm06', name: 'Lucas', sex: 'm', src: 'Male_Adult_06' },
  { id: 'm07', name: 'Paul', sex: 'm', src: 'Male_Adult_07' },
  { id: 'm08', name: 'Antoine', sex: 'm', src: 'Male_Adult_08' },
  { id: 'm09', name: 'Kenji', sex: 'm', src: 'Male_Adult_09' },
  { id: 'm10', name: 'Mehdi', sex: 'm', src: 'Male_Adult_10' },
  { id: 'm11', name: 'Julien', sex: 'm', src: 'Male_Adult_11' },
  { id: 'm12', name: 'Moussa', sex: 'm', src: 'Male_Adult_12' },
  { id: 'm13', name: 'Pierre', sex: 'm', src: 'Male_Adult_13' },
  { id: 'm14', name: 'Gérard', sex: 'm', src: 'Male_Adult_14' },
  { id: 'm15', name: 'Karim', sex: 'm', src: 'Male_Adult_15' },
  { id: 'm16', name: 'Nathan', sex: 'm', src: 'Male_Adult_16' },
  { id: 'm17', name: 'Rayan', sex: 'm', src: 'Male_Adult_17' },
  { id: 'm18', name: 'Ibrahim', sex: 'm', src: 'Male_Adult_18' },
  { id: 'm19', name: 'Omar', sex: 'm', src: 'Male_Adult_19' },
  { id: 'm20', name: 'Vincent', sex: 'm', src: 'Male_Adult_20' },
  { id: 'm21', name: 'Youssef', sex: 'm', src: 'Male_Adult_21' },
];

export const DEFAULT_PERSON = 'm04';

export function personById(id: string | undefined): Person {
  return PEOPLE.find((p) => p.id === id) ?? PEOPLE.find((p) => p.id === DEFAULT_PERSON)!;
}
