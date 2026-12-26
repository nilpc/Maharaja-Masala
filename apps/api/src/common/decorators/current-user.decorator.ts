import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { ShopUserRow } from "../database.service";

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ShopUserRow => {
    const req = ctx.switchToHttp().getRequest();
    return req.shopUser;
  },
);
