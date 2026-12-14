import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { FARE_TYPES, SEAT_PREFERENCES, FareType, SeatPreference } from '../../domain/seat-claim.ts';
import { ValidationError } from '../../../../shared/kernel/errors.ts';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A selection must be either a *complete* explicit seat (carriage + seatNo)
 * or *no* seat at all (auto-assign / preference). A half-specified seat is
 * a client bug, and silently auto-assigning would hide it.
 */
@ValidatorConstraint({ name: 'seatSelectionShape', async: false })
class SeatSelectionShape implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value !== 'object') return false;
    const sel = value as { carriage?: unknown; seatNo?: unknown };
    const hasCarriage = typeof sel.carriage === 'string' && sel.carriage.length > 0;
    const hasSeatNo = typeof sel.seatNo === 'string' && sel.seatNo.length > 0;
    return hasCarriage === hasSeatNo;
  }

  defaultMessage(): string {
    return 'carriage and seatNo must be provided together';
  }
}

export class PassengerDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @IsNotEmpty()
  fullName!: string;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @IsIn(FARE_TYPES as readonly string[])
  fareType!: FareType;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idDocumentRef?: string;

  @IsOptional()
  @IsUUID()
  savedPassengerId?: string;
}

export class SeatSelectionDto {
  @IsOptional()
  @IsString()
  @MaxLength(16)
  carriage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  seatNo?: string;

  @IsOptional()
  @IsIn(SEAT_PREFERENCES as readonly string[])
  preference?: SeatPreference;
}

export class CreateBookingDto {
  @IsUUID()
  scheduleId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(ISO_DATE, { message: 'journeyDate must be an ISO date, YYYY-MM-DD' })
  journeyDate!: string;

  @ArrayNotEmpty()
  @ArrayMaxSize(9)
  @ValidateNested({ each: true })
  @Type(() => PassengerDto)
  passengers!: PassengerDto[];

  @IsOptional()
  @ArrayMaxSize(9)
  @ValidateNested({ each: true })
  @Validate(SeatSelectionShape, { each: true })
  @Type(() => SeatSelectionDto)
  seats?: SeatSelectionDto[];

  @IsOptional()
  @IsString()
  @Length(1, 32)
  promoCode?: string;
}

/**
 * The contract requires `Idempotency-Key` (8–128 chars) on every creating
 * POST (FR-14, INV-M03, INV-G05). Validated here rather than in the use
 * case so a malformed key never reaches the database.
 */
export function requireIdempotencyKey(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value.length < 8 || value.length > 128) {
    throw new ValidationError('Idempotency-Key must be between 8 and 128 characters.', [
      { field: 'Idempotency-Key', issue: 'expected 8–128 characters' },
    ]);
  }
  return value;
}
