import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { APPROVAL_ACTIONS, PAYMENT_KINDS } from "@maharaja/shared";

export class RemoveDeviceDto {
  @ApiProperty()
  @IsUUID("4")
  id: string;
}

export class OrderMessageDto {
  @ApiProperty()
  @IsUUID("4")
  id: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  revision: number;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  message: string;
}

export class RescheduleDto {
  @ApiProperty()
  @IsUUID("4")
  id: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  revision: number;

  @ApiProperty({ example: "2099-01-15" })
  @IsString()
  from: string;

  @ApiProperty({ example: "2099-01-16" })
  @IsString()
  to: string;
}

export class ScheduleDecisionDto {
  @ApiProperty()
  @IsUUID("4")
  id: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  revision: number;

  @ApiProperty({ enum: ["Approve", "Decline"] })
  @IsIn(["Approve", "Decline"])
  decision: "Approve" | "Decline";
}

export class RequestApprovalCodeDto {
  @ApiProperty()
  @IsUUID("4")
  id: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  revision: number;

  @ApiProperty({ enum: APPROVAL_ACTIONS })
  @IsIn(APPROVAL_ACTIONS)
  action: "approveException" | "Refunded" | "Settled";
}

export class RecordPaymentDto {
  @ApiProperty()
  @IsUUID("4")
  id: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  revision: number;

  @ApiProperty({ enum: PAYMENT_KINDS.filter((k) => k !== "Collected") })
  @IsIn(["Settled", "Refund approved", "Refunded"])
  kind: "Settled" | "Refund approved" | "Refunded";

  @ApiProperty()
  @IsInt()
  @Min(1)
  amount: number;

  @ApiProperty({ enum: ["COD"] })
  @IsIn(["COD"], { message: "Cash settlement or refund only." })
  method: "COD";

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reference: string;

  @ApiPropertyOptional({ description: "6-digit email approval code for Settled/Refunded" })
  @IsOptional()
  @IsString()
  approval?: string;
}
