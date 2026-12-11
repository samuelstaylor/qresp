import { useRef, useState } from "react";
import PropTypes from "prop-types";
import Link from "next/link";

import { Box, Grow, Paper, Popper, Typography } from "@mui/material";

import { InternalStyledButton } from "./button";
import { EXPLORE_TABS } from "./Explore/ExploreTabs";

// The header's "Explorer" item. Clicking it opens record search, as it
// always has; hovering (or focusing) it lists every Explore page -- records,
// scripts/figures/data and comparing calculations -- so the newer ones are
// found without knowing they exist. Same pattern as CuratorNavMenu: the menu
// renders inside the hover area (no portal) so moving into it keeps it open.
const ExplorerNavMenu = ({ text, active, icon }) => {
  const anchor = useRef(null);
  const closeTimer = useRef(null);
  const [open, setOpen] = useState(false);

  const show = () => {
    clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hide = () => {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 150);
  };

  return (
    <Box
      ref={anchor}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) hide();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
      sx={{ display: "inline-flex", position: "relative" }}
      data-testid="explorer-nav"
    >
      <InternalStyledButton text={text} url="/explorer" active={active} icon={icon} />
      <Popper
        open={open}
        anchorEl={anchor.current}
        placement="bottom-start"
        disablePortal
        transition
        sx={{ zIndex: 1300 }}
      >
        {({ TransitionProps }) => (
          <Grow {...TransitionProps} style={{ transformOrigin: "top left" }} timeout={150}>
            <Paper
              elevation={8}
              role="menu"
              aria-label="Explore"
              data-testid="explorer-nav-menu"
              sx={{ mt: 0.5, p: 1, width: 360, borderRadius: 2 }}
            >
              <Typography
                variant="overline"
                component="div"
                sx={{ px: 1.5, pt: 0.5, color: "text.secondary", letterSpacing: "0.1em" }}
              >
                Explore
              </Typography>
              {EXPLORE_TABS.map(({ value, label, href, Icon, description }) => (
                <Box
                  key={value}
                  component={Link}
                  href={href}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  data-testid={`explorer-nav-${value}`}
                  sx={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 1.5,
                    px: 1.5,
                    py: 1,
                    borderRadius: 1.5,
                    color: "text.primary",
                    textDecoration: "none",
                    "&:hover, &:focus-visible": { bgcolor: "rgba(128,0,0,0.06)", outline: "none" },
                  }}
                >
                  <Icon sx={{ color: "#800000", mt: 0.25 }} fontSize="small" />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={700}>
                      {label}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ lineHeight: 1.4 }}>
                      {description}
                    </Typography>
                  </Box>
                </Box>
              ))}
            </Paper>
          </Grow>
        )}
      </Popper>
    </Box>
  );
};

ExplorerNavMenu.propTypes = {
  text: PropTypes.string.isRequired,
  active: PropTypes.bool,
  icon: PropTypes.node,
};

export default ExplorerNavMenu;
