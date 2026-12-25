/**
 * The most characters that Active Directory stores in an attribute (`rangeUpper`
 * in its schema). The forms and the API schemas both read this table, so that a
 * value that is too long is refused with the name of its field.
 */
export const FIELD_LIMITS = {
  givenName: 64,
  sn: 64,
  displayName: 256,
  description: 1024,
  mail: 256,
  /** One address of the list. */
  proxyAddresses: 1123,
  userPrincipalName: 1024,
  telephoneNumber: 64,
  mobile: 64,
  title: 128,
  department: 64,
  company: 64,
  physicalDeliveryOfficeName: 128,
  streetAddress: 1024,
  l: 128,
  st: 128,
  postalCode: 40,
  co: 128,
  /** Of a computer. */
  location: 1024,
  /** The logon name of a user; the schema allows more, but SAM does not. */
  samAccountName: 20,
  /** The name of an object. The display name of a new user becomes its name too. */
  cn: 64,
  ou: 64,
} as const;

export type LimitedField = keyof typeof FIELD_LIMITS;
