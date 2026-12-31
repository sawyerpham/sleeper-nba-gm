import React from "react";

const make = (Tag, base) => function Heading({ className = "", children, ...rest }) {
  return <Tag className={`${base} ${className}`.trim()} {...rest}>{children}</Tag>;
};

export const Title = make("h2", "box-title");
export const Label = make("span", "box-label");
export const SubLabel = make("h3", "box-label");
